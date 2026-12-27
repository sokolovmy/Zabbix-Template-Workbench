/**
 * Общие части ядра правок (контракт W1; XML/JSON – W2): схема, обход пути,
 * цикл применения операций и текстовые утилиты. Формат-специфичная логика
 * (сериализация значений, вставка/удаление) – в `yaml.ts`, `xml.ts`,
 * `json.ts`.
 */
import { xmlItemName } from '../form/locate';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  AstEntryNode,
  AstMappingNode,
  AstNode,
  AstSequenceNode,
} from '../../../docs/contracts/ast';
import type {
  EditOp,
  EditPath,
  EditReplacement,
  EditResult,
  EditSkipReason,
  EditSkipped,
  EditValue,
} from '../../../docs/contracts/edit';
import type { Rule } from '../../../docs/contracts/diagnostics';
import { XML } from '../../../docs/contracts/diagnostics';
import { isSupportedVersion } from '../versions';

/* --------------------------------------------------------------- текст */

export function lineStartOf(text: string, pos: number): number {
  let i = Math.max(0, Math.min(pos, text.length));
  while (i > 0 && text[i - 1] !== '\n') i--;
  return i;
}

/** Позиция конца содержимого строки (до перевода строки). */
export function lineContentEnd(text: string, pos: number): number {
  let i = Math.max(0, Math.min(pos, text.length));
  while (i < text.length && text[i] !== '\n') i++;
  return i;
}

/** Конец строки, включая перевод (LF/CRLF): для удаления строк и добавления в конец. */
export function lineEndWithNewline(text: string, pos: number): number {
  let end = lineContentEnd(text, pos);
  if (text[end] === '\r') end++;
  if (text[end] === '\n') end++;
  return end;
}

export function pad(indent: number): string {
  return ' '.repeat(indent);
}

/** Колонка позиции (отступ относительно начала строки). */
export function columnOf(text: string, pos: number): number {
  return pos - lineStartOf(text, pos);
}

/** Есть ли в тексте перевод строки (для выбора CRLF). */
export function detectEol(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/* ------------------------------------------------- значения и обход */

export function isScalarValue(v: EditValue): v is string | number | boolean | null {
  return v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

export function isEmptyContainer(v: EditValue): boolean {
  if (Array.isArray(v)) return v.length === 0;
  return typeof v === 'object' && v !== null && Object.keys(v).length === 0;
}

/** Значение AST как обычное JS-значение (для перезаписи контейнеров). */
export function astToValue(node: AstNode): EditValue {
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

export function loadRootRule(version: string, schemasDir: string): Rule | null {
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

export function resolveRule(rule: Rule, seg: string | number): Rule | null {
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
    const prefix = r.prefix ?? '';
    // XML адресует элементы списка строковым ключом (`prefix`, `prefix1`, …);
    // YAML/JSON – числовым индексом. Строковый ключ проходит только при совпадении
    // с префиксом (иначе это не элемент списка).
    const xmlKey =
      typeof seg === 'string' &&
      (seg === prefix || (seg.startsWith(prefix) && /^\d+$/.test(seg.slice(prefix.length))));
    if (typeof seg !== 'number' && !xmlKey) return null;
    const el =
      r.rules && !Array.isArray(r.rules) ? (r.rules as Record<string, Rule>)[prefix] : undefined;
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

export function ruleAt(root: Rule, segments: EditPath): Rule | null {
  let rule = root;
  for (const seg of segments) {
    const next = resolveRule(rule, seg);
    if (!next) return null;
    rule = next;
  }
  return rule;
}

/** Порядок ключей mapping – порядок `rules` схемы (= порядок экспорта/файлов). */
export function orderKeys(rule: Rule | null): string[] | null {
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
export function defaultRule(rule: Rule | null): Rule | null {
  if (!rule) return null;
  if (rule.type & XML.MULTIPLE && Array.isArray(rule.rules)) {
    for (const b of rule.rules as Rule[]) if (b.default !== undefined) return b;
    return null;
  }
  return rule;
}

export function isDefaultValue(rule: Rule | null, value: EditValue): boolean {
  if (!rule || rule.default === undefined) return false;
  if (!isScalarValue(value)) return false;
  const raw = rule.default;
  const inMap = rule.in;
  const resolved =
    inMap && Object.prototype.hasOwnProperty.call(inMap, String(raw)) ? inMap[String(raw)] : raw;
  return String(value) === String(resolved) || String(value) === String(raw);
}

/* ---------------------------------------------------------------- обход */

export type WalkTarget =
  | { kind: 'value'; node: AstNode; entry: AstEntryNode | null }
  | { kind: 'missing-key'; mapping: AstMappingNode; key: string }
  | { kind: 'append-seq'; sequence: AstSequenceNode }
  | { kind: 'error'; reason: EditSkipReason };

/** Цель обхода без ошибки (ошибку отсекает форматный `computeOp`). */
export type ResolvedTarget = Exclude<WalkTarget, { kind: 'error' }>;

export function walkTarget(root: AstNode, segments: EditPath): WalkTarget {
  if (segments.length === 0) return { kind: 'error', reason: 'not-found' };
  let node: AstNode = root;
  let entry: AstEntryNode | null = null;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const last = i === segments.length - 1;
    if (node.kind === 'mapping') {
      // XML: список – это mapping с тегами `item`, `item1`…; номер – позиция в нём.
      const parent = segments[i - 1];
      const tag = typeof parent === 'string' ? xmlItemName(parent) : null;
      const list =
        typeof seg === 'number' &&
        node.entries.every((en) => String(en.key.value).replace(/\d+$/, '') === tag);
      if (typeof seg !== 'string' && !list) return { kind: 'error', reason: 'type-mismatch' };
      const e = list
        ? node.entries[seg as number]
        : node.entries.find((en) => String(en.key.value) === seg);
      if (!e) {
        return last && typeof seg === 'string'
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

export interface OpContext {
  schema: Rule | null;
  eol: string;
}

export interface OpOutcome {
  replacements: EditReplacement[];
  error: EditSkipReason | null;
}

export type ComputeOp = (text: string, root: AstNode, op: EditOp, ctx: OpContext) => OpOutcome;

/**
 * Цикл применения операций (общий для всех форматов): операции в порядке
 * следования, диапазоны каждой – относительно исходного текста; пересечение с
 * уже применённой – `conflict`; входы не мутируются.
 */
export function runOps(
  text: string,
  root: AstNode,
  ops: EditOp[],
  ctx: OpContext,
  computeOp: ComputeOp,
): EditResult {
  const replacements: EditReplacement[] = [];
  const skipped: EditSkipped[] = [];
  for (const op of ops) {
    const outcome = computeOp(text, root, op, ctx);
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

/** Документ с ошибками разбора: все операции пропущены, текст не изменён. */
export function parseErrorResult(text: string, ops: EditOp[]): EditResult {
  const skipped: EditSkipped[] = ops.map((op) => ({ path: op.path, reason: 'parse-error' }));
  return { text, replacements: [], skipped };
}

/** Версия Zabbix из AST: `zabbix_export` → `version` (для XML/JSON). */
export function versionFromAst(root: AstNode): string | null {
  if (root.kind !== 'mapping') return null;
  const zbx = root.entries.find((e) => String(e.key.value) === 'zabbix_export');
  if (!zbx || zbx.value.kind !== 'mapping') return null;
  const v = zbx.value.entries.find((e) => String(e.key.value) === 'version');
  if (!v || v.value.kind !== 'scalar') return null;
  const val = v.value.value;
  return val === null ? null : String(val);
}
