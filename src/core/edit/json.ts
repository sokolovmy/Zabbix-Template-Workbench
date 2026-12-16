/**
 * Ядро правок (контракт W1; JSON – W2): минимальные текстовые правки JSON-документа.
 *
 * Правка – хирургическая замена диапазона исходного текста: всё вне затронутых
 * диапазонов (отступы, порядок ключей, экранирование соседей) сохраняется байт
 * в байт. Особенности формата:
 * - строки экранируются по-JSON (`\"`, `\\`, короткие escape для управляющих);
 *   смена типа скаляра (строка ↔ число/boolean/null) заменяет скаляр целиком;
 * - контейнеры сериализуются заново (style `flow`): pretty – по строке на
 *   элемент с отступом схемы документа (шаг вложенности определяется по
 *   документу), иначе компактно;
 * - добавление/удаление записи учитывает запятые: вставка перед якорем – с
 *   запятой, в конец – запятая после последнего значения, удаление последнего –
 *   вместе с запятой предыдущего; единственный элемент контейнера – `{}`/`[]`;
 * - новый ключ встаёт в порядок экспорта Zabbix (порядок `rules` схемы);
 *   дефолт схемы при отсутствующем ключе не записывается.
 */
import type {
  AstEntryNode,
  AstMappingNode,
  AstNode,
  AstScalarNode,
  AstSequenceNode,
} from '../../../docs/contracts/ast';
import type { EditOp, EditOptions, EditResult, EditValue } from '../../../docs/contracts/edit';
import type { FormScalar } from '../../../docs/contracts/view';
import { parseJson } from '../parse/json';
import { isSupportedVersion } from '../versions';
import {
  columnOf,
  defaultRule,
  detectEol,
  isDefaultValue,
  isScalarValue,
  lineContentEnd,
  lineStartOf,
  loadRootRule,
  orderKeys,
  pad,
  parseErrorResult,
  ruleAt,
  runOps,
  versionFromAst,
  walkTarget,
  type OpContext,
  type OpOutcome,
  type ResolvedTarget,
} from './common';

type SetOp = Extract<EditOp, { kind: 'set' }>;

/* --------------------------------------------------------------- текст */

/** Экранирование строки по JSON: короткие escape для управляющих, иначе как есть. */
function escapeJsonString(s: string): string {
  let out = '';
  for (const ch of s) {
    switch (ch) {
      case '"':
        out += '\\"';
        break;
      case '\\':
        out += '\\\\';
        break;
      case '\n':
        out += '\\n';
        break;
      case '\r':
        out += '\\r';
        break;
      case '\t':
        out += '\\t';
        break;
      case '\b':
        out += '\\b';
        break;
      case '\f':
        out += '\\f';
        break;
      default: {
        const code = ch.charCodeAt(0);
        if (code < 0x20) out += `\\u${code.toString(16).padStart(4, '0')}`;
        else out += ch;
      }
    }
  }
  return out;
}

function serializeJsonScalar(v: FormScalar): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  return `"${escapeJsonString(v)}"`;
}

/**
 * Значение как JSON: pretty – по строке на элемент (вложенность от baseIndent,
 * шаг unit), иначе компактно. Скаляры – всегда инлайн.
 */
function serializeJsonValue(
  value: EditValue,
  baseIndent: number,
  unit: number,
  eol: string,
  pretty: boolean,
): string {
  if (value === null || typeof value !== 'object') {
    return serializeJsonScalar(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (!pretty) {
      return `[${value.map((v) => serializeJsonValue(v, baseIndent, unit, eol, false)).join(',')}]`;
    }
    const items = value.map(
      (v) =>
        `${pad(baseIndent + unit)}${serializeJsonValue(v, baseIndent + unit, unit, eol, true)}`,
    );
    return `[${eol}${items.join(`,${eol}`)}${eol}${pad(baseIndent)}]`;
  }
  const keys = Object.keys(value);
  if (keys.length === 0) return '{}';
  if (!pretty) {
    const props = keys.map(
      (k) =>
        `"${escapeJsonString(k)}":${serializeJsonValue(value[k], baseIndent, unit, eol, false)}`,
    );
    return `{${props.join(',')}}`;
  }
  const props = keys.map(
    (k) =>
      `${pad(baseIndent + unit)}"${escapeJsonString(k)}": ${serializeJsonValue(
        value[k],
        baseIndent + unit,
        unit,
        eol,
        true,
      )}`,
  );
  return `{${eol}${props.join(`,${eol}`)}${eol}${pad(baseIndent)}}`;
}

/** Позиция начинается с отступа (после начала строки только пробелы). */
function startsOwnLine(text: string, pos: number): boolean {
  return text.slice(lineStartOf(text, pos), pos).trim() === '';
}

/** Запись на своей строке: перед ключом отступ, после значения – запятая или конец строки. */
function isJsonOwnLine(text: string, entry: AstEntryNode): boolean {
  if (!startsOwnLine(text, entry.range.start)) return false;
  const rest = text.slice(entry.value.range.end, lineContentEnd(text, entry.value.range.end));
  const t = rest.trim();
  return t === '' || t === ',';
}

/** Шаг вложенности: разница отступов родителя и его первого потомка (экспорт – 4). */
function detectIndentUnit(text: string, root: AstNode): number {
  if (root.kind !== 'mapping') return 4;
  for (const e of root.entries) {
    const v = e.value;
    if (v.kind !== 'mapping' && v.kind !== 'sequence') continue;
    const children = v.kind === 'mapping' ? v.entries : v.items;
    if (children.length === 0) continue;
    const unit = columnOf(text, children[0].range.start) - columnOf(text, e.range.start);
    if (unit > 0) return unit;
  }
  return 4;
}

/* ---------------------------------------------------------------- обход */

function computeOp(
  text: string,
  root: AstNode,
  op: EditOp,
  ctx: OpContext,
  unit: number,
): OpOutcome {
  const target = walkTarget(root, op.path);
  if (target.kind === 'error') return { replacements: [], error: target.reason };
  if (op.kind === 'remove') return removeTarget(text, target);
  return setTarget(text, target, op, ctx, unit);
}

/* ---------------------------------------------------------------- правки */

function setTarget(
  text: string,
  target: ResolvedTarget,
  op: SetOp,
  ctx: OpContext,
  unit: number,
): OpOutcome {
  if (target.kind === 'missing-key') return addEntry(text, target, op, ctx, unit);
  if (target.kind === 'append-seq') return appendItem(text, target, op, ctx, unit);
  const { node, entry } = target;

  if (node.kind === 'scalar' && isScalarValue(op.value)) {
    return setScalar(node, op.value);
  }
  // Контейнерное значение (или смена типа): перезапись диапазона значения.
  const keyCol = entry ? columnOf(text, entry.range.start) : columnOf(text, node.range.start);
  const pretty = entry ? isJsonOwnLine(text, entry) : startsOwnLine(text, node.range.start);
  const newText = serializeJsonValue(op.value, keyCol, unit, ctx.eol, pretty);
  return { replacements: [{ range: node.range, newText }], error: null };
}

/** Скаляр: строка – контент кавычек, смена типа – скаляр целиком. */
function setScalar(node: AstScalarNode, value: FormScalar): OpOutcome {
  if (node.value === value) return { replacements: [], error: null };
  if (node.style === 'double' && typeof value === 'string' && node.valueRange) {
    return {
      replacements: [{ range: node.valueRange, newText: escapeJsonString(value) }],
      error: null,
    };
  }
  return {
    replacements: [{ range: node.range, newText: serializeJsonScalar(value) }],
    error: null,
  };
}

/** Новый ключ: позиция – порядок схемы, запятая – по соседям. */
function addEntry(
  text: string,
  target: Extract<ResolvedTarget, { kind: 'missing-key' }>,
  op: SetOp,
  ctx: OpContext,
  unit: number,
): OpOutcome {
  const { mapping, key } = target;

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

  if (anchor) {
    const indent = columnOf(text, anchor.range.start);
    const pretty = isJsonOwnLine(text, anchor);
    const prop = buildProp(key, op.value, indent, unit, ctx.eol, pretty);
    if (pretty) {
      const pos = lineStartOf(text, anchor.range.start);
      return {
        replacements: [
          { range: { start: pos, end: pos }, newText: `${pad(indent)}${prop},${ctx.eol}` },
        ],
        error: null,
      };
    }
    return {
      replacements: [
        { range: { start: anchor.range.start, end: anchor.range.start }, newText: `${prop}, ` },
      ],
      error: null,
    };
  }

  const last = mapping.entries[mapping.entries.length - 1];
  if (!last) return insertIntoEmpty(text, mapping, key, op.value, ctx, unit);

  const indent = columnOf(text, last.range.start);
  const closePos = mapping.range.end - 1; // `}`
  const gap = text.slice(last.value.range.end, closePos);
  const multiline = gap.includes('\n');
  const prop = buildProp(key, op.value, indent, unit, ctx.eol, multiline);
  // gap (перевод строки + отступ `}`) сохраняется после новой записи.
  return {
    replacements: [
      {
        range: { start: last.value.range.end, end: closePos },
        newText: multiline ? `,${ctx.eol}${pad(indent)}${prop}${gap}` : `, ${prop}${gap}`,
      },
    ],
    error: null,
  };
}

function buildProp(
  key: string,
  value: EditValue,
  indent: number,
  unit: number,
  eol: string,
  pretty: boolean,
): string {
  return `"${escapeJsonString(key)}": ${serializeJsonValue(value, indent, unit, eol, pretty)}`;
}

/** Пустой объект: вставка внутрь (база – колонка ключа-владельца, как у значения). */
function insertIntoEmpty(
  text: string,
  mapping: AstMappingNode,
  key: string,
  value: EditValue,
  ctx: OpContext,
  unit: number,
): OpOutcome {
  const parentEntry = mapping.parent && mapping.parent.kind === 'entry' ? mapping.parent : null;
  const baseIndent = parentEntry
    ? columnOf(text, parentEntry.range.start)
    : columnOf(text, mapping.range.start);
  const inside = { start: mapping.range.start + 1, end: mapping.range.end - 1 };
  const pretty = parentEntry
    ? isJsonOwnLine(text, parentEntry)
    : startsOwnLine(text, mapping.range.start);
  if (pretty) {
    const prop = buildProp(key, value, baseIndent + unit, unit, ctx.eol, true);
    return {
      replacements: [
        {
          range: inside,
          newText: `${ctx.eol}${pad(baseIndent + unit)}${prop}${ctx.eol}${pad(baseIndent)}`,
        },
      ],
      error: null,
    };
  }
  const prop = buildProp(key, value, baseIndent, unit, ctx.eol, false);
  return { replacements: [{ range: inside, newText: ` ${prop} ` }], error: null };
}

/** Элемент в конец массива: запятая после последнего элемента. */
function appendItem(
  text: string,
  target: Extract<ResolvedTarget, { kind: 'append-seq' }>,
  op: SetOp,
  ctx: OpContext,
  unit: number,
): OpOutcome {
  const sequence = target.sequence;
  const closePos = sequence.range.end - 1; // `]`

  if (sequence.items.length === 0) {
    // Пустой массив: база – колонка ключа-владельца (как у значения), стиль – по его строке.
    const parentEntry =
      sequence.parent && sequence.parent.kind === 'entry' ? sequence.parent : null;
    const baseIndent = parentEntry
      ? columnOf(text, parentEntry.range.start)
      : columnOf(text, sequence.range.start);
    const pretty = parentEntry
      ? isJsonOwnLine(text, parentEntry)
      : startsOwnLine(text, sequence.range.start);
    const val = serializeJsonValue(op.value, baseIndent + unit, unit, ctx.eol, pretty);
    if (pretty) {
      return {
        replacements: [
          {
            range: { start: sequence.range.start + 1, end: closePos },
            newText: `${ctx.eol}${pad(baseIndent + unit)}${val}${ctx.eol}${pad(baseIndent)}`,
          },
        ],
        error: null,
      };
    }
    return {
      replacements: [{ range: { start: closePos, end: closePos }, newText: val }],
      error: null,
    };
  }

  const last = sequence.items[sequence.items.length - 1];
  const indent = columnOf(text, last.range.start);
  const gap = text.slice(last.range.end, closePos);
  const multiline = gap.includes('\n');
  const val = serializeJsonValue(op.value, indent, unit, ctx.eol, multiline);
  // gap (перевод строки + отступ `]`) сохраняется после нового элемента.
  return {
    replacements: [
      {
        range: { start: last.range.end, end: closePos },
        newText: multiline ? `,${ctx.eol}${pad(indent)}${val}${gap}` : `, ${val}${gap}`,
      },
    ],
    error: null,
  };
}

/** Удаление записи/элемента: запятая соседа, единственный элемент – `{}`/`[]`. */
function removeTarget(text: string, target: ResolvedTarget): OpOutcome {
  if (target.kind === 'missing-key' || target.kind === 'append-seq') {
    return { replacements: [], error: 'not-found' };
  }
  const { node, entry } = target;
  if (entry) {
    const parent = entry.parent;
    if (!parent || parent.kind !== 'mapping') return { replacements: [], error: 'not-found' };
    return removeMember(
      text,
      entry.range.start,
      entry.value.range.end,
      parent,
      parent.entries.indexOf(entry),
    );
  }
  const parent = node.parent;
  if (!parent || parent.kind !== 'sequence') return { replacements: [], error: 'not-found' };
  return removeMember(text, node.range.start, node.range.end, parent, parent.items.indexOf(node));
}

function removeMember(
  text: string,
  start: number,
  end: number,
  container: AstMappingNode | AstSequenceNode,
  index: number,
): OpOutcome {
  const members: AstNode[] =
    container.kind === 'mapping' ? container.entries.map((e) => e.value) : container.items;
  if (index < 0 || index >= members.length) return { replacements: [], error: 'not-found' };

  if (members.length === 1) {
    const open = container.kind === 'mapping' ? '{}' : '[]';
    return { replacements: [{ range: container.range, newText: open }], error: null };
  }

  // Запятая после удаляемого члена?
  let i = end;
  while (i < text.length && /\s/.test(text[i])) i++;
  const hasComma = text[i] === ',';
  const rest = text.slice(end, lineContentEnd(text, end)).trim();
  const ownLine = startsOwnLine(text, start) && (rest === '' || rest === ',');

  if (hasComma) {
    if (ownLine) {
      const ls = lineStartOf(text, start);
      let e = i + 1;
      if (text[e] === '\r') e++;
      if (text[e] === '\n') e++;
      return { replacements: [{ range: { start: ls, end: e }, newText: '' }], error: null };
    }
    let s = start;
    while (s > 0 && /\s/.test(text[s - 1])) s--;
    return { replacements: [{ range: { start: s, end: i + 1 }, newText: '' }], error: null };
  }

  // Последний член: запятая после предыдущего входит в удаление.
  const prev = members[index - 1];
  if (!prev) return { replacements: [], error: 'not-found' };
  let j = prev.range.end;
  while (j < text.length && /\s/.test(text[j])) j++;
  if (text[j] !== ',') return { replacements: [], error: 'not-found' };
  return { replacements: [{ range: { start: j, end }, newText: '' }], error: null };
}

/* ---------------------------------------------------------------- вход */

/**
 * `applyEdits` для JSON: парсит `parseJson`, версия – из документа
 * (`zabbix_export.version`), порядок ключей и дефолты – из `schemas/<версия>.json`.
 */
export function applyEditsJson(text: string, ops: EditOp[], opts: EditOptions = {}): EditResult {
  const { document, errors } = parseJson(text);
  if (errors.length > 0) return parseErrorResult(text, ops);
  const version = opts.version !== undefined ? opts.version : versionFromAst(document.root);
  const schema =
    opts.schemasDir && version && isSupportedVersion(version)
      ? loadRootRule(version, opts.schemasDir)
      : null;
  const ctx: OpContext = { schema, eol: detectEol(text) };
  const unit = detectIndentUnit(text, document.root);
  return runOps(text, document.root, ops, ctx, (t, root, op, c) => computeOp(t, root, op, c, unit));
}
