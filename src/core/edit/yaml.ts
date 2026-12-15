/**
 * Ядро правок (контракт W1): минимальные текстовые правки YAML-документа.
 *
 * Правка – хирургическая замена диапазона исходного текста: отступы, кавычки,
 * комментарии и порядок ключей везде, кроме затронутых строк, сохраняются.
 * Стиль исходного скаляра (кавычки, блочный заголовок) сохраняется, если новое
 * значение в этом стиле представимо; новый ключ встаёт в порядок экспорта
 * Zabbix (порядок `rules` в `schemas/<версия>.json`); дефолт схемы при
 * отсутствующем теге не записывается. XML/JSON – W2.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  AstEntryNode,
  AstMappingNode,
  AstNode,
  AstScalarNode,
  AstSequenceNode,
} from '../../../docs/contracts/ast';
import type {
  EditOp,
  EditOptions,
  EditPath,
  EditReplacement,
  EditResult,
  EditSkipReason,
  EditSkipped,
  EditValue,
} from '../../../docs/contracts/edit';
import type { FormScalar } from '../../../docs/contracts/view';
import type { Rule } from '../../../docs/contracts/diagnostics';
import { XML } from '../../../docs/contracts/diagnostics';
import { parseYaml } from '../parse/yaml';
import { detectVersion, isSupportedVersion } from '../versions';

type SetOp = Extract<EditOp, { kind: 'set' }>;

/** Цель обхода без ошибки (ошибку отсекает `computeOp`). */
type ResolvedTarget = Exclude<WalkTarget, { kind: 'error' }>;

/* --------------------------------------------------------------- текст */

function lineStartOf(text: string, pos: number): number {
  let i = Math.max(0, Math.min(pos, text.length));
  while (i > 0 && text[i - 1] !== '\n') i--;
  return i;
}

/** Позиция конца содержимого строки (до перевода строки). */
function lineContentEnd(text: string, pos: number): number {
  let i = Math.max(0, Math.min(pos, text.length));
  while (i < text.length && text[i] !== '\n') i++;
  return i;
}

/** Конец строки, включая перевод (LF/CRLF): для удаления строк и добавления в конец. */
function lineEndWithNewline(text: string, pos: number): number {
  let end = lineContentEnd(text, pos);
  if (text[end] === '\r') end++;
  if (text[end] === '\n') end++;
  return end;
}

/**
 * Конец охвата значения в тексте. У блочных скаляров диапазон AST уже упирается
 * в границу строки (LF – после `\n`, CRLF – перед `\n`), иначе он расширяется
 * до конца строки (хвостовой комментарий и перевод строки входят в удаляемый/
 * заменяемый участок).
 */
function valueEnd(text: string, node: AstNode): number {
  const end = node.range.end;
  if (end <= 0) return end;
  const prev = text[end - 1];
  if (prev === '\n' || prev === '\r') {
    return text[end] === '\n' ? end + 1 : end;
  }
  return lineEndWithNewline(text, end);
}

/** Позиция `:` записи на строке ключа. */
function colonPos(text: string, entry: AstEntryNode): number {
  const from = entry.keyRange ? entry.keyRange.end : entry.range.start;
  const end = lineContentEnd(text, from);
  for (let i = from; i <= end; i++) {
    if (text[i] === ':') return i;
  }
  return from;
}

/** Начало строки элемента последовательности: дефис на своей строке или отдельной (`-`). */
function itemLineStart(text: string, itemStart: number): { start: number; dashAbs: number | null } {
  const ls = lineStartOf(text, itemStart);
  const prefix = text.slice(ls, itemStart);
  if (/^\s*-/.test(prefix)) {
    return { start: ls, dashAbs: ls + prefix.indexOf('-') };
  }
  if (ls > 0) {
    let pe = ls - 1;
    if (text[pe] === '\n') {
      pe--;
      if (text[pe] === '\r') pe--;
    }
    if (pe >= 0) {
      const ps = lineStartOf(text, pe);
      const prevLine = text.slice(ps, pe + 1);
      if (prevLine.trim() === '-') {
        return { start: ps, dashAbs: ps + prevLine.indexOf('-') };
      }
    }
  }
  return { start: ls, dashAbs: null };
}

/** После позиции до конца строки только пробелы (значению ничего не мешает). */
function restOfLineBlank(text: string, pos: number): boolean {
  return text.slice(pos, lineContentEnd(text, pos)).trim() === '';
}

function pad(indent: number): string {
  return ' '.repeat(indent);
}

/* ------------------------------------------------- сериализация скаляров */

/** Порт `Escaper::$escapees/$escaped` (Symfony YAML 5.1.3, коммит zabbix.lock). */
const DOUBLE_ESCAPES: Record<string, string> = {
  '\\': '\\\\',
  '"': '\\"',
  '\x00': '\\0',
  '\x01': '\\x01',
  '\x02': '\\x02',
  '\x03': '\\x03',
  '\x04': '\\x04',
  '\x05': '\\x05',
  '\x06': '\\x06',
  '\x07': '\\a',
  '\x08': '\\b',
  '\x09': '\\t',
  '\x0a': '\\n',
  '\x0b': '\\v',
  '\x0c': '\\f',
  '\x0d': '\\r',
  '\x0e': '\\x0e',
  '\x0f': '\\x0f',
  '\x10': '\\x10',
  '\x11': '\\x11',
  '\x12': '\\x12',
  '\x13': '\\x13',
  '\x14': '\\x14',
  '\x15': '\\x15',
  '\x16': '\\x16',
  '\x17': '\\x17',
  '\x18': '\\x18',
  '\x19': '\\x19',
  '\x1a': '\\e',
  '\x1b': '\\x1b',
  '\x1c': '\\x1c',
  '\x1d': '\\x1d',
  '\x1e': '\\x1e',
  '\x1f': '\\x1f',
  '\x7f': '\\x7f',
  '\u0085': '\\N',
  '\u00a0': '\\_',
  '\u2028': '\\L',
  '\u2029': '\\P',
};

function escapeDoubleContent(s: string): string {
  let out = '';
  for (const ch of s) out += DOUBLE_ESCAPES[ch] ?? ch;
  return out;
}

const SINGLE_QUOTE_WORDS = ['null', '~', 'true', 'false', 'y', 'n', 'yes', 'no', 'on', 'off'];
const HEX_RE = /^0x[0-9a-f_]+$/i;
const UNDERSCORE_NUM_RE = /^[0-9]+[_0-9]*$/;
const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const TS_RE =
  /^\d{4}-\d{1,2}-\d{1,2}(?:[Tt]|[ \t]+)\d{1,2}:\d{2}:\d{2}(?:\.\d*)?(?:[ \t]*(?:Z|[-+]\d{1,2}(?::\d{2})?))?$/;

/** Порт `Escaper::requiresDoubleQuoting`. */
function requiresDoubleQuoting(s: string): boolean {
  return /[\x00-\x1f\x7f\u0085\u00a0\u2028\u2029]/.test(s);
}

/** Порт `Escaper::requiresSingleQuoting` (с учётом `/x`-пробелов в шаблоне PHP). */
function requiresSingleQuoting(s: string): boolean {
  if (SINGLE_QUOTE_WORDS.includes(s.toLowerCase())) return true;
  return /[ \t\n\r\v\f'"{:}\[\],&*#?]|^[-?|<>=!%@` ]/.test(s);
}

function isNumericString(s: string): boolean {
  return NUM_RE.test(s.trim());
}

/**
 * Порт `Inline::dump` для скаляров: цифры и «числоподобные» – в одинарных
 * кавычках, управляющие символы – в двойных с экранированием, иначе plainly.
 */
function dumpScalar(v: FormScalar): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  const s = v;
  if (s === '') return "''";
  if (/^\d+$/.test(s)) return `'${s}'`;
  if (isNumericString(s)) return `'${s}'`;
  if (requiresDoubleQuoting(s)) return `"${escapeDoubleContent(s)}"`;
  if (requiresSingleQuoting(s) || UNDERSCORE_NUM_RE.test(s) || HEX_RE.test(s) || TS_RE.test(s)) {
    return `'${s.replace(/'/g, "''")}'`;
  }
  return s;
}

function dumpKey(k: string): string {
  return dumpScalar(k);
}

function serializeFlow(v: EditValue): string {
  if (Array.isArray(v)) return `[${v.map(serializeFlow).join(', ')}]`;
  if (typeof v === 'object' && v !== null) {
    const entries = Object.entries(v).map(([k, x]) => `${dumpKey(k)}: ${serializeFlow(x)}`);
    return entries.length === 0 ? '{}' : `{ ${entries.join(', ')} }`;
  }
  return dumpScalar(v);
}

function isScalarValue(v: EditValue): v is FormScalar {
  return v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

function isEmptyContainer(v: EditValue): boolean {
  if (Array.isArray(v)) return v.length === 0;
  return typeof v === 'object' && v !== null && Object.keys(v).length === 0;
}

function flowEmpty(v: EditValue): string {
  return Array.isArray(v) ? '[]' : '{}';
}

/** Многострочная строка как литеральный блок (флаг DUMP_MULTI_LINE_LITERAL_BLOCK). */
function canLiteralBlock(s: string): boolean {
  return s.includes('\n') && !s.includes('\r') && !s.endsWith('\n') && !s.startsWith(' ');
}

/** Новое значение влезает в блочный заголовок исходного скаляра. */
function canBlockContent(style: 'literal' | 'folded', s: string): boolean {
  if (s.endsWith('\n') || s.includes('\r') || s.startsWith(' ')) return false;
  if (style === 'folded' && s.includes('\n')) return false;
  return true;
}

/* ------------------------------------------------- сериализация контейнеров */

function mapEntryLines(k: string, v: EditValue, indent: number, eol: string): string[] {
  const p = pad(indent);
  if (isScalarValue(v)) return [`${p}${dumpKey(k)}: ${dumpScalar(v)}`];
  if (isEmptyContainer(v)) return [`${p}${dumpKey(k)}: ${flowEmpty(v)}`];
  return [`${p}${dumpKey(k)}:`, ...blockLines(v, indent + 2, eol)];
}

/** Блочная сериализация значения (indent – колонка первой строки). */
function blockLines(value: EditValue, indent: number, eol: string): string[] {
  const p = pad(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${p}[]`];
    return value.flatMap((item) => seqItemLines(item, indent, eol));
  }
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value);
    if (keys.length === 0) return [`${p}{}`];
    return keys.flatMap((k) => mapEntryLines(k, value[k], indent, eol));
  }
  return [`${p}${dumpScalar(value)}`];
}

/** Элемент последовательности; вложенная map – компактно (`- key: value`, как в экспорте). */
function seqItemLines(item: EditValue, indent: number, eol: string): string[] {
  const p = pad(indent);
  if (isScalarValue(item)) {
    if (typeof item === 'string' && canLiteralBlock(item)) {
      return [
        `${p}- |`,
        ...item.split('\n').map((l) => (l === '' ? '' : `${pad(indent + 2)}${l}`)),
      ];
    }
    return [`${p}- ${dumpScalar(item)}`];
  }
  if (isEmptyContainer(item)) return [`${p}- ${flowEmpty(item)}`];
  if (Array.isArray(item)) return [`${p}-`, ...blockLines(item, indent + 2, eol)];
  const keys = Object.keys(item);
  const k0 = keys[0];
  const v0 = item[k0];
  const head =
    isScalarValue(v0) || isEmptyContainer(v0)
      ? `${p}- ${dumpKey(k0)}: ${isScalarValue(v0) ? dumpScalar(v0) : flowEmpty(v0)}`
      : `${p}- ${dumpKey(k0)}:`;
  const body = isScalarValue(v0) || isEmptyContainer(v0) ? [] : blockLines(v0, indent + 4, eol);
  const rest = keys.slice(1).flatMap((k) => mapEntryLines(k, item[k], indent + 2, eol));
  return [head, ...body, ...rest];
}

/** Строки новой записи mapping (ключ + значение) на заданной колонке. */
function newEntryLines(key: string, value: EditValue, indent: number, eol: string): string[] {
  const p = pad(indent);
  if (isScalarValue(value)) {
    if (typeof value === 'string' && canLiteralBlock(value)) {
      return [
        `${p}${dumpKey(key)}: |`,
        ...value.split('\n').map((l) => (l === '' ? '' : `${pad(indent + 2)}${l}`)),
      ];
    }
    return [`${p}${dumpKey(key)}: ${dumpScalar(value)}`];
  }
  if (isEmptyContainer(value)) return [`${p}${dumpKey(key)}: ${flowEmpty(value)}`];
  return [`${p}${dumpKey(key)}:`, ...blockLines(value, indent + 2, eol)];
}

/** Значение AST как обычное JS-значение (для перезаписи flow-контейнеров). */
function astToValue(node: AstNode): EditValue {
  switch (node.kind) {
    case 'scalar':
      return node.value;
    case 'sequence':
      return node.items.map(astToValue);
    case 'mapping': {
      const o: Record<string, EditValue> = {};
      for (const e of node.entries) o[String(e.key.value)] = astToValue(e.value);
      return o;
    }
    default:
      return null;
  }
}

/* ---------------------------------------------------------------- схема */

const schemaCache = new Map<string, Rule>();

function loadRootRule(version: string, schemasDir: string): Rule | null {
  const key = `${schemasDir}\u0000${version}`;
  const cached = schemaCache.get(key);
  if (cached) return cached;
  if (!isSupportedVersion(version)) return null;
  let schema: Rule;
  try {
    schema = JSON.parse(fs.readFileSync(path.join(schemasDir, `${version}.json`), 'utf8')) as Rule;
  } catch {
    return null;
  }
  const root: Rule = { type: XML.ARRAY, rules: { zabbix_export: schema } };
  schemaCache.set(key, root);
  return root;
}

function resolveRule(rule: Rule, seg: string | number): Rule | null {
  let r = rule;
  // MULTIPLE-ветки сливаются в один map-правило (порядок – объединение, первое вхождение).
  while (r.type & XML.MULTIPLE && Array.isArray(r.rules)) {
    const merged: Record<string, Rule> = {};
    let any = false;
    for (const b of r.rules as Rule[]) {
      if (b.rules && !Array.isArray(b.rules)) {
        for (const [k, v] of Object.entries(b.rules)) {
          if (!(k in merged)) merged[k] = v;
          any = true;
        }
      }
    }
    if (!any) return null;
    r = { type: XML.ARRAY, rules: merged };
  }
  if (r.type & XML.INDEXED_ARRAY) {
    if (typeof seg !== 'number') return null;
    const el =
      r.rules && !Array.isArray(r.rules)
        ? (r.rules as Record<string, Rule>)[r.prefix ?? '']
        : undefined;
    return el ?? null;
  }
  if (r.type & XML.ARRAY) {
    if (typeof seg === 'number') return null;
    const child =
      r.rules && !Array.isArray(r.rules) ? (r.rules as Record<string, Rule>)[seg] : undefined;
    return child ?? null;
  }
  return null;
}

function ruleAt(root: Rule, segments: EditPath): Rule | null {
  let rule = root;
  for (const seg of segments) {
    const next = resolveRule(rule, seg);
    if (!next) return null;
    rule = next;
  }
  return rule;
}

/** Порядок ключей mapping – порядок `rules` схемы (= порядок экспорта/файлов). */
function orderKeys(rule: Rule | null): string[] | null {
  if (!rule) return null;
  if (rule.type & XML.MULTIPLE && Array.isArray(rule.rules)) {
    const keys: string[] = [];
    for (const b of rule.rules as Rule[]) {
      if (b.rules && !Array.isArray(b.rules)) {
        for (const k of Object.keys(b.rules)) if (!keys.includes(k)) keys.push(k);
      }
    }
    return keys.length > 0 ? keys : null;
  }
  if (rule.type & XML.ARRAY && rule.rules && !Array.isArray(rule.rules)) {
    return Object.keys(rule.rules);
  }
  return null;
}

/** Правило с дефолтом: у MULTIPLE – первая ветка с `default`. */
function defaultRule(rule: Rule | null): Rule | null {
  if (!rule) return null;
  if (rule.type & XML.MULTIPLE && Array.isArray(rule.rules)) {
    for (const b of rule.rules as Rule[]) if (b.default !== undefined) return b;
    return null;
  }
  return rule;
}

function isDefaultValue(rule: Rule | null, value: EditValue): boolean {
  if (!rule || rule.default === undefined) return false;
  if (!isScalarValue(value)) return false;
  const raw = rule.default;
  const inMap = rule.in;
  const resolved =
    inMap && Object.prototype.hasOwnProperty.call(inMap, String(raw)) ? inMap[String(raw)] : raw;
  return String(value) === String(resolved) || String(value) === String(raw);
}

/* ---------------------------------------------------------------- обход */

type WalkTarget =
  | { kind: 'value'; node: AstNode; entry: AstEntryNode | null }
  | { kind: 'missing-key'; mapping: AstMappingNode; key: string }
  | { kind: 'append-seq'; sequence: AstSequenceNode }
  | { kind: 'error'; reason: EditSkipReason };

function walkTarget(root: AstNode, path: EditPath): WalkTarget {
  if (path.length === 0) return { kind: 'error', reason: 'not-found' };
  let node: AstNode = root;
  let entry: AstEntryNode | null = null;
  for (let i = 0; i < path.length; i++) {
    const seg = path[i];
    const last = i === path.length - 1;
    if (node.kind === 'mapping') {
      if (typeof seg !== 'string') return { kind: 'error', reason: 'type-mismatch' };
      const e = node.entries.find((en) => String(en.key.value) === seg);
      if (!e) {
        return last
          ? { kind: 'missing-key', mapping: node, key: seg }
          : { kind: 'error', reason: 'not-found' };
      }
      entry = e;
      node = e.value;
    } else if (node.kind === 'sequence') {
      if (typeof seg !== 'number') return { kind: 'error', reason: 'type-mismatch' };
      if (seg >= node.items.length) {
        return last && seg === node.items.length
          ? { kind: 'append-seq', sequence: node }
          : { kind: 'error', reason: 'out-of-range' };
      }
      entry = null;
      node = node.items[seg];
    } else if (node.kind === 'scalar') {
      if (last) return { kind: 'value', node, entry };
      return { kind: 'error', reason: 'not-found' };
    } else {
      return { kind: 'error', reason: 'not-found' };
    }
  }
  if (node.kind === 'document') return { kind: 'error', reason: 'not-found' };
  return { kind: 'value', node, entry };
}

/* ---------------------------------------------------------------- правки */

interface OpContext {
  schema: Rule | null;
  eol: string;
}

interface OpOutcome {
  replacements: EditReplacement[];
  error: EditSkipReason | null;
}

/** Замена значения существующего скаляра с сохранением стиля. */
function scalarReplacement(
  text: string,
  node: AstScalarNode,
  newValue: FormScalar,
  eol: string,
): EditReplacement[] {
  const vr = node.valueRange;
  if (!vr) return [];
  if (node.style === 'literal' || node.style === 'folded') {
    if (typeof newValue === 'string' && canBlockContent(node.style, newValue)) {
      const contentIndent = vr.start - lineStartOf(text, vr.start);
      const lines = newValue
        .split('\n')
        .map((l, i) => (i === 0 || l === '' ? l : `${pad(contentIndent)}${l}`));
      return [{ range: vr, newText: `${lines.join(eol)}${eol}` }];
    }
    // Блочный заголовок не представим – скаляр вместо блока (заголовок входит в диапазон).
    return [
      {
        range: { start: node.range.start, end: valueEnd(text, node) },
        newText: `${dumpScalar(newValue)}${eol}`,
      },
    ];
  }
  if (node.style === 'single') {
    if (typeof newValue === 'string' && !requiresDoubleQuoting(newValue)) {
      return [{ range: vr, newText: newValue.replace(/'/g, "''") }];
    }
    return [
      { range: { start: node.range.start, end: node.range.end }, newText: dumpScalar(newValue) },
    ];
  }
  if (node.style === 'double') {
    if (typeof newValue === 'string') {
      return [{ range: vr, newText: escapeDoubleContent(newValue) }];
    }
    return [
      { range: { start: node.range.start, end: node.range.end }, newText: dumpScalar(newValue) },
    ];
  }
  return [{ range: vr, newText: dumpScalar(newValue) }];
}

/** Вставка значения после `:` (implicit) или после дефиса (`-`). */
function insertImplicit(
  text: string,
  node: AstScalarNode,
  entry: AstEntryNode | null,
  value: EditValue,
  ctx: OpContext,
): OpOutcome {
  const pos = node.range.start;
  const anchorCol = entry
    ? entry.range.start - lineStartOf(text, entry.range.start)
    : node.range.start - 1;
  const restBlank = restOfLineBlank(text, pos);
  if (isScalarValue(value)) {
    if (typeof value === 'string' && canLiteralBlock(value) && restBlank) {
      const lines = value.split('\n').map((l) => (l === '' ? '' : `${pad(anchorCol + 2)}${l}`));
      return {
        replacements: [
          { range: { start: pos, end: pos }, newText: ` |${ctx.eol}${lines.join(ctx.eol)}` },
        ],
        error: null,
      };
    }
    return {
      replacements: [{ range: { start: pos, end: pos }, newText: ` ${dumpScalar(value)}` }],
      error: null,
    };
  }
  if (restBlank) {
    return {
      replacements: [
        {
          range: { start: pos, end: pos },
          newText: `${ctx.eol}${blockLines(value, anchorCol + 2, ctx.eol).join(ctx.eol)}`,
        },
      ],
      error: null,
    };
  }
  return {
    replacements: [{ range: { start: pos, end: pos }, newText: ` ${serializeFlow(value)}` }],
    error: null,
  };
}

/** Добавление нового ключа в mapping: позиция – порядок экспорта, иначе конец. */
function addEntry(
  text: string,
  target: Extract<WalkTarget, { kind: 'missing-key' }>,
  op: SetOp,
  ctx: OpContext,
): OpOutcome {
  const { mapping, key } = target;

  if (mapping.style === 'flow') {
    const obj = astToValue(mapping) as Record<string, EditValue>;
    const keys = Object.keys(obj);
    const order = ctx.schema ? orderKeys(ruleAt(ctx.schema, op.path.slice(0, -1))) : null;
    let at = keys.length;
    if (order && order.includes(key)) {
      const idx = order.indexOf(key);
      at = keys.length;
      for (let i = 0; i < keys.length; i++) {
        const ki = order.indexOf(keys[i]);
        if (ki !== -1 && ki > idx) {
          at = i;
          break;
        }
      }
    }
    const newKeys = [...keys.slice(0, at), key, ...keys.slice(at)];
    const out: Record<string, EditValue> = {};
    for (const k of newKeys) out[k] = k === key ? op.value : obj[k];
    return {
      replacements: [
        {
          range: { start: mapping.range.start, end: mapping.range.end },
          newText: serializeFlow(out),
        },
      ],
      error: null,
    };
  }

  if (ctx.schema && isScalarValue(op.value)) {
    const rule = defaultRule(ruleAt(ctx.schema, op.path));
    if (isDefaultValue(rule, op.value)) {
      return { replacements: [], error: 'default-value' };
    }
  }

  const order = ctx.schema ? orderKeys(ruleAt(ctx.schema, op.path.slice(0, -1))) : null;
  const idx = order && order.includes(key) ? order.indexOf(key) : -1;
  let anchor: AstEntryNode | null = null;
  if (order && idx >= 0) {
    for (const e of mapping.entries) {
      const si = order.indexOf(String(e.key.value));
      if (si !== -1 && si > idx) {
        anchor = e;
        break;
      }
    }
  }
  const ref = anchor ?? mapping.entries[mapping.entries.length - 1];
  const indent = ref.range.start - lineStartOf(text, ref.range.start);
  const lines = newEntryLines(key, op.value, indent, ctx.eol);

  if (anchor) {
    // Вставка над блоком комментариев: комментарий остаётся при своей записи.
    let pos = lineStartOf(text, anchor.range.start);
    while (pos > 0) {
      let pe = pos - 1;
      if (text[pe] === '\n') {
        pe--;
        if (text[pe] === '\r') pe--;
      }
      if (pe < 0) break;
      const ps = lineStartOf(text, pe);
      if (
        !text
          .slice(ps, pe + 1)
          .trim()
          .startsWith('#')
      )
        break;
      pos = ps;
    }
    return {
      replacements: [
        { range: { start: pos, end: pos }, newText: `${lines.join(ctx.eol)}${ctx.eol}` },
      ],
      error: null,
    };
  }

  const pos = valueEnd(text, ref.value);
  let insertion = `${lines.join(ctx.eol)}${ctx.eol}`;
  if (pos > 0 && text[pos - 1] !== '\n') insertion = `${ctx.eol}${insertion}`;
  return { replacements: [{ range: { start: pos, end: pos }, newText: insertion }], error: null };
}

/** Добавление элемента в конец последовательности. */
function appendItem(
  text: string,
  target: Extract<WalkTarget, { kind: 'append-seq' }>,
  op: SetOp,
  ctx: OpContext,
): OpOutcome {
  const sequence = target.sequence;
  const last = sequence.items[sequence.items.length - 1];
  if (sequence.style === 'flow') {
    const arr = astToValue(sequence) as EditValue[];
    arr.push(op.value);
    return {
      replacements: [
        {
          range: { start: sequence.range.start, end: sequence.range.end },
          newText: serializeFlow(arr),
        },
      ],
      error: null,
    };
  }
  const { dashAbs } = itemLineStart(text, last.range.start);
  const dashCol =
    dashAbs !== null
      ? dashAbs - lineStartOf(text, dashAbs)
      : last.range.start - lineStartOf(text, last.range.start);
  const pos = valueEnd(text, last);
  const lines = seqItemLines(op.value, dashCol, ctx.eol);
  let insertion = `${lines.join(ctx.eol)}${ctx.eol}`;
  if (pos > 0 && text[pos - 1] !== '\n') insertion = `${ctx.eol}${insertion}`;
  return { replacements: [{ range: { start: pos, end: pos }, newText: insertion }], error: null };
}

function setTarget(text: string, target: ResolvedTarget, op: SetOp, ctx: OpContext): OpOutcome {
  if (target.kind === 'missing-key') return addEntry(text, target, op, ctx);
  if (target.kind === 'append-seq') return appendItem(text, target, op, ctx);
  const { node, entry } = target;

  if (node.kind === 'scalar' && node.implicit && node.valueRange === null) {
    return insertImplicit(text, node, entry, op.value, ctx);
  }

  if (entry) {
    const colon = colonPos(text, entry);
    const keyCol = entry.range.start - lineStartOf(text, entry.range.start);
    const end = valueEnd(text, node);
    if (node.kind === 'scalar' && node.valueRange !== null) {
      if (isScalarValue(op.value)) {
        return { replacements: scalarReplacement(text, node, op.value, ctx.eol), error: null };
      }
      if (isEmptyContainer(op.value)) {
        return {
          replacements: [
            { range: { start: colon + 1, end }, newText: ` ${flowEmpty(op.value)}${ctx.eol}` },
          ],
          error: null,
        };
      }
      return {
        replacements: [
          {
            range: { start: colon + 1, end },
            newText: `${ctx.eol}${blockLines(op.value, keyCol + 2, ctx.eol).join(ctx.eol)}${ctx.eol}`,
          },
        ],
        error: null,
      };
    }
    // Контейнер (mapping/sequence).
    if (node.kind === 'mapping' || node.kind === 'sequence') {
      if (node.style === 'flow') {
        if (isScalarValue(op.value)) {
          return {
            replacements: [
              { range: { start: colon + 1, end }, newText: ` ${dumpScalar(op.value)}${ctx.eol}` },
            ],
            error: null,
          };
        }
        return {
          replacements: [
            {
              range: { start: node.range.start, end: node.range.end },
              newText: serializeFlow(op.value),
            },
          ],
          error: null,
        };
      }
    }
    if (isScalarValue(op.value)) {
      return {
        replacements: [
          { range: { start: colon + 1, end }, newText: ` ${dumpScalar(op.value)}${ctx.eol}` },
        ],
        error: null,
      };
    }
    if (isEmptyContainer(op.value)) {
      return {
        replacements: [
          { range: { start: colon + 1, end }, newText: ` ${flowEmpty(op.value)}${ctx.eol}` },
        ],
        error: null,
      };
    }
    return {
      replacements: [
        {
          range: { start: colon + 1, end },
          newText: `${ctx.eol}${blockLines(op.value, keyCol + 2, ctx.eol).join(ctx.eol)}${ctx.eol}`,
        },
      ],
      error: null,
    };
  }

  // Элемент последовательности (entry === null; пустой путь отсекает walkTarget).
  const { dashAbs } = itemLineStart(text, node.range.start);
  const start = dashAbs ?? node.range.start;
  const dashCol =
    dashAbs !== null
      ? dashAbs - lineStartOf(text, dashAbs)
      : node.range.start - lineStartOf(text, node.range.start);
  const end = valueEnd(text, node);
  if (node.kind === 'scalar' && node.valueRange !== null) {
    if (isScalarValue(op.value)) {
      return { replacements: scalarReplacement(text, node, op.value, ctx.eol), error: null };
    }
    return {
      replacements: [
        {
          range: { start, end },
          newText: `${seqItemLines(op.value, dashCol, ctx.eol).join(ctx.eol)}${ctx.eol}`,
        },
      ],
      error: null,
    };
  }
  if (isScalarValue(op.value)) {
    const inline =
      typeof op.value === 'string' && canLiteralBlock(op.value)
        ? `- |${ctx.eol}${op.value
            .split('\n')
            .map((l) => (l === '' ? '' : `${pad(dashCol + 2)}${l}`))
            .join(ctx.eol)}`
        : `- ${dumpScalar(op.value)}`;
    return {
      replacements: [{ range: { start, end }, newText: `${inline}${ctx.eol}` }],
      error: null,
    };
  }
  return {
    replacements: [
      {
        range: { start, end },
        newText: `${seqItemLines(op.value, dashCol, ctx.eol).join(ctx.eol)}${ctx.eol}`,
      },
    ],
    error: null,
  };
}

function removeTarget(text: string, target: ResolvedTarget, ctx: OpContext): OpOutcome {
  if (target.kind === 'missing-key' || target.kind === 'append-seq') {
    return { replacements: [], error: 'not-found' };
  }
  const { node, entry } = target;
  if (entry) {
    const parent = entry.parent;
    if (parent && parent.kind === 'mapping' && parent.style === 'flow') {
      const obj = astToValue(parent) as Record<string, EditValue>;
      delete obj[String(entry.key.value)];
      return {
        replacements: [
          {
            range: { start: parent.range.start, end: parent.range.end },
            newText: serializeFlow(obj),
          },
        ],
        error: null,
      };
    }
    const start = lineStartOf(text, entry.range.start);
    // Первый ключ компактного элемента (`- key: value`): дефис остаётся с переводом
    // строки, значение и его строка уходят (иначе следующая строка склеилась бы).
    const prefix = text.slice(start, entry.range.start);
    if (/^\s*-\s+$/.test(prefix)) {
      const dashAbs = start + prefix.indexOf('-');
      return {
        replacements: [
          { range: { start: dashAbs, end: valueEnd(text, entry.value) }, newText: `-${ctx.eol}` },
        ],
        error: null,
      };
    }
    return {
      replacements: [{ range: { start, end: valueEnd(text, entry.value) }, newText: '' }],
      error: null,
    };
  }
  const parent = node.parent;
  if (parent && parent.kind === 'sequence' && parent.style === 'flow') {
    const arr = astToValue(parent) as EditValue[];
    const idx = parent.items.indexOf(node);
    if (idx >= 0) arr.splice(idx, 1);
    return {
      replacements: [
        {
          range: { start: parent.range.start, end: parent.range.end },
          newText: serializeFlow(arr),
        },
      ],
      error: null,
    };
  }
  const { start } = itemLineStart(text, node.range.start);
  const end = valueEnd(text, node);
  if (end <= start) return { replacements: [], error: 'not-found' };
  return { replacements: [{ range: { start, end }, newText: '' }], error: null };
}

function computeOp(text: string, root: AstNode, op: EditOp, ctx: OpContext): OpOutcome {
  const target = walkTarget(root, op.path);
  if (target.kind === 'error') return { replacements: [], error: target.reason };
  if (op.kind === 'remove') return removeTarget(text, target, ctx);
  return setTarget(text, target, op, ctx);
}

/* ---------------------------------------------------------------- вход */

/**
 * `applyEdits`: единственный вход ядра правок (контракт W1). Операции
 * применяются в порядке следования; диапазоны каждой – относительно исходного
 * текста; входы не мутируются.
 */
export function applyEdits(text: string, ops: EditOp[], opts: EditOptions = {}): EditResult {
  const { document, errors } = parseYaml(text);
  if (errors.length > 0) {
    const skipped: EditSkipped[] = ops.map((op) => ({ path: op.path, reason: 'parse-error' }));
    return { text, replacements: [], skipped };
  }
  const version = opts.version !== undefined ? opts.version : detectVersion(text);
  const schema =
    opts.schemasDir && version && isSupportedVersion(version)
      ? loadRootRule(version, opts.schemasDir)
      : null;
  const ctx: OpContext = { schema, eol: text.includes('\r\n') ? '\r\n' : '\n' };

  const replacements: EditReplacement[] = [];
  const skipped: EditSkipped[] = [];
  for (const op of ops) {
    const outcome = computeOp(text, document.root, op, ctx);
    if (outcome.error) {
      skipped.push({ path: op.path, reason: outcome.error });
      continue;
    }
    const fresh = outcome.replacements.filter(
      (rep) => rep.newText !== text.slice(rep.range.start, rep.range.end),
    );
    if (fresh.length === 0) continue;
    const conflict = fresh.some((rep) =>
      replacements.some((ex) => ex.range.start < rep.range.end && rep.range.start < ex.range.end),
    );
    if (conflict) {
      skipped.push({ path: op.path, reason: 'conflict' });
      continue;
    }
    replacements.push(...fresh);
  }
  replacements.sort((a, b) => a.range.start - b.range.start);

  let out = text;
  for (let i = replacements.length - 1; i >= 0; i--) {
    const rep = replacements[i];
    out = out.slice(0, rep.range.start) + rep.newText + out.slice(rep.range.end);
  }
  return { text: out, replacements, skipped };
}
