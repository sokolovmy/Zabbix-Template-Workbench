/**
 * Ядро правок (контракт W1; XML – W2): минимальные текстовые правки XML-документа.
 *
 * Правка – хирургическая замена диапазона исходного текста: всё вне затронутых
 * диапазонов (пролог, комментарии, отступы, сущности) сохраняется байт в байт.
 * Особенности формата:
 * - текст экранируется (`&`, `<`, `>`; в атрибутах плюс кавычка-разделитель),
 *   значение из одних пробелов – CDATA (как `CXmlExportWriter::writeCData`);
 * - повторные теги нумеруются парсером (суффикс = число ключей родителя на
 *   момент вставки, `xml_to_array`): новый элемент группы встаёт в позицию,
 *   где парсер присвоит ему нужный суффикс; удаление элемента перенумеровывает
 *   последующих (перевразбор текста);
 * - список (JS-массив) – повторные теги: имя – база существующей группы,
 *   иначе `prefix` схемы (INDEXED_ARRAY), иначе имя ключа;
 * - новый ключ встаёт в порядок экспорта Zabbix (порядок `rules` схемы);
 *   дефолт схемы при отсутствующем теге не записывается.
 */
import { xmlItemName } from '../form/locate';
import type {
  AstEntryNode,
  AstMappingNode,
  AstNode,
  AstScalarNode,
} from '../../../docs/contracts/ast';
import type { EditOp, EditOptions, EditResult, EditValue } from '../../../docs/contracts/edit';
import type { Rule } from '../../../docs/contracts/diagnostics';
import { XML as XMLFlags } from '../../../docs/contracts/diagnostics';
import { parseXml } from '../parse/xml';
import { isSupportedVersion } from '../versions';
import {
  columnOf,
  defaultRule,
  detectEol,
  isDefaultValue,
  isEmptyContainer,
  isScalarValue,
  lineContentEnd,
  lineEndWithNewline,
  lineStartOf,
  loadRootRule,
  orderKeys,
  pad,
  parseErrorResult,
  resolveRule,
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

/** Экранирование текстового содержимого (`XMLWriter::text`: & < >). */
function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Экранирование значения атрибута (+ кавычка-разделитель). */
function escapeAttr(s: string, quote: string): string {
  const out = escapeText(s);
  return quote === "'" ? out.replace(/'/g, '&apos;') : out.replace(/"/g, '&quot;');
}

/** Значение из одних пробелов – CDATA (экспорт Zabbix; пробельный текст парсер игнорирует). */
function canCdata(s: string): boolean {
  return s !== '' && s.trim() === '' && !s.includes(']]>');
}

/** Скаляр как содержимое тега: CDATA для пробельных, иначе экранированный текст. */
function dumpXmlText(v: EditValue): string {
  if (v === null) return '';
  if (typeof v === 'string') {
    if (canCdata(v)) return `<![CDATA[${v}]]>`;
    return escapeText(v);
  }
  return String(v);
}

/** Элемент на своей строке (вставка/удаление строчными правилами). */
function isOwnLine(text: string, start: number, end: number): boolean {
  const ls = lineStartOf(text, start);
  if (text.slice(ls, start).trim() !== '') return false;
  return text.slice(end, lineContentEnd(text, end)).trim() === '';
}

/** Шаг вложенности: разница отступов родителя и его первого потомка (экспорт – 4). */
function detectIndentUnit(text: string, root: AstNode): number {
  if (root.kind !== 'mapping') return 4;
  for (const e of root.entries) {
    if (e.value.kind !== 'mapping') continue;
    const children = childEntries(e.value);
    if (children.length === 0) continue;
    const unit = columnOf(text, children[0].range.start) - columnOf(text, e.range.start);
    if (unit > 0) return unit;
  }
  return 4;
}

/** Дочерние записи mapping (атрибуты – записи внутри открывающего тега). */
function childEntries(mapping: AstMappingNode): AstEntryNode[] {
  return mapping.entries.filter((e) => e.range.start >= mapping.range.start);
}

function isAttrEntry(entry: AstEntryNode): boolean {
  const parent = entry.parent;
  return !!parent && parent.kind === 'mapping' && entry.range.start < parent.range.start;
}

/* ------------------------------------------------- сериализация значений */

/** Имя тега повторных элементов: `prefix` схемы (INDEXED_ARRAY), иначе ключ. */
function arrayTag(key: string, rule: Rule | null): string {
  if (rule && rule.type & XMLFlags.INDEXED_ARRAY && rule.prefix) return rule.prefix;
  // Без правила схемы (параметры препроцессинга) – по правилу экспорта Zabbix.
  return xmlItemName(key);
}

/** Правило элемента INDEXED_ARRAY (ветка `rules[prefix]`). */
function itemRuleOf(rule: Rule | null): Rule | null {
  if (!rule || !(rule.type & XMLFlags.INDEXED_ARRAY)) return null;
  if (!rule.rules || Array.isArray(rule.rules)) return null;
  return (rule.rules as Record<string, Rule>)[rule.prefix ?? ''] ?? null;
}

/**
 * База группы повторных тегов в существующем mapping: все ключи – `base` или
 * `base`+цифры, первый ключ без цифрового суффикса (первое вхождение его не
 * получает). Иначе – null (коллизия имён или одиночный тег с цифрой).
 */
function groupBaseOf(mapping: AstMappingNode): string | null {
  const keys = mapping.entries.map((e) => String(e.key.value));
  if (keys.length === 0) return null;
  const base = keys[0];
  if (/\d$/.test(base)) return null;
  for (const k of keys) {
    if (!k.startsWith(base)) return null;
    const rest = k.slice(base.length);
    if (rest !== '' && !/^\d+$/.test(rest)) return null;
  }
  return base;
}

/**
 * Элемент `<tag>...</tag>` (без ведующего отступа). Контейнеры сериализуются
 * вложенно: pretty – по строке на элемент с отступом indent+unit.
 */
function elementText(
  tag: string,
  value: EditValue,
  indent: number,
  unit: number,
  eol: string,
  rule: Rule | null,
  pretty: boolean,
): string {
  if (isScalarValue(value)) return `<${tag}>${dumpXmlText(value)}</${tag}>`;
  if (isEmptyContainer(value)) return `<${tag}></${tag}>`;
  const inner = containerInner(tag, value, rule, indent, unit, eol, pretty, null);
  if (!pretty) return `<${tag}>${inner}</${tag}>`;
  return `<${tag}>${eol}${inner}${pad(indent)}</${tag}>`;
}

/** Содержимое `<key>...</key>` для контейнерного значения (без самого тега). */
function containerInner(
  key: string,
  value: EditValue,
  rule: Rule | null,
  indent: number,
  unit: number,
  eol: string,
  pretty: boolean,
  existingBase: string | null,
): string {
  const childIndent = indent + unit;
  const pieces: string[] = [];
  const push = (tag: string, v: EditValue, r: Rule | null): void => {
    const el = elementText(tag, v, childIndent, unit, eol, r, pretty);
    pieces.push(pretty ? pad(childIndent) + el : el);
  };
  if (Array.isArray(value)) {
    const tag = existingBase ?? arrayTag(key, rule);
    const itemRule = itemRuleOf(rule);
    for (const item of value) push(tag, item, itemRule);
  } else if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      push(k, v, rule ? resolveRule(rule, k) : null);
    }
  }
  return pretty ? `${pieces.join(eol)}${eol}` : pieces.join('');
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

/** Замена значения существующей записи (скаляр или контейнер). */
function setTarget(
  text: string,
  target: ResolvedTarget,
  op: SetOp,
  ctx: OpContext,
  unit: number,
): OpOutcome {
  if (target.kind === 'missing-key') return addEntry(text, target, op, ctx, unit);
  // В XML нет последовательностей (списки – mapping с суффиксами).
  if (target.kind === 'append-seq') return { replacements: [], error: 'not-found' };
  const { node, entry } = target;
  if (!entry) return { replacements: [], error: 'not-found' };

  if (isAttrEntry(entry)) {
    if (!isScalarValue(op.value)) return { replacements: [], error: 'type-mismatch' };
    return setAttr(text, entry, node, op.value);
  }

  if (node.kind === 'scalar') {
    // valueRange null бывает у self-closing (`<a/>`) – setScalar его разворачивает.
    if (isScalarValue(op.value)) return setScalar(text, entry, node, op.value);
    return replaceContent(text, entry, node, op.value, op.path, ctx, unit);
  }
  if (node.kind === 'mapping') {
    return replaceContent(text, entry, node, op.value, op.path, ctx, unit);
  }
  return { replacements: [], error: 'not-found' };
}

/** Скаляр: контент тега; self-closing (`<a/>`, valueRange null) разворачивается в пару тегов. */
function setScalar(
  text: string,
  entry: AstEntryNode,
  node: AstScalarNode,
  value: EditValue,
): OpOutcome {
  // У self-closing valueRange null; range zero-width на `/`.
  const vr = node.valueRange ?? node.range;
  const escaped = dumpXmlText(value);
  if (vr.start === vr.end && text[vr.start] === '/') {
    const kr = entry.keyRange;
    if (!kr) return { replacements: [], error: 'not-found' };
    const tag = text.slice(kr.start, kr.end);
    return {
      replacements: [
        { range: { start: vr.start, end: vr.start + 2 }, newText: `>${escaped}</${tag}>` },
      ],
      error: null,
    };
  }
  return { replacements: [{ range: vr, newText: escaped }], error: null };
}

/** Значение атрибута: контент между кавычками (valueRange включает закрывающую). */
function setAttr(text: string, entry: AstEntryNode, node: AstNode, value: EditValue): OpOutcome {
  const vr = node.kind === 'scalar' ? node.valueRange : null;
  if (!vr) return { replacements: [], error: 'not-found' };
  const contentEnd = vr.end - 1; // позиция закрывающей кавычки
  const quote = text[contentEnd];
  const escaped = typeof value === 'string' ? escapeAttr(value, quote) : dumpXmlText(value);
  return {
    replacements: [{ range: { start: vr.start, end: contentEnd }, newText: escaped }],
    error: null,
  };
}

/** Замена содержимого элемента (скаляр → текст, контейнер → вложенные теги). */
function replaceContent(
  text: string,
  entry: AstEntryNode,
  node: AstNode,
  value: EditValue,
  path: EditOp['path'],
  ctx: OpContext,
  unit: number,
): OpOutcome {
  const mapping = node.kind === 'mapping' ? node : null;
  const rule = ctx.schema ? ruleAt(ctx.schema, path) : null;
  const indent = columnOf(text, entry.range.start);
  const pretty = isOwnLine(text, entry.range.start, entry.range.end);
  const inner = serializeInner(entry, value, rule, indent, unit, ctx.eol, pretty, mapping);

  const attrs = mapping ? mapping.entries.filter((e) => isAttrEntry(e)) : [];
  if (attrs.length > 0 && mapping) {
    // Атрибуты живут в открывающем теге: заменяем от пробела перед первым
    // атрибутом до конца содержимого (атрибуты и старые дети уходят).
    let start = attrs[0].range.start;
    while (start > 0 && /\s/.test(text[start - 1])) start--;
    const selfClosing =
      mapping.range.start === mapping.range.end && text[mapping.range.start] === '/';
    const kr = entry.keyRange;
    if (selfClosing) {
      if (!kr) return { replacements: [], error: 'not-found' };
      const tag = text.slice(kr.start, kr.end);
      return {
        replacements: [
          {
            range: { start, end: mapping.range.start + 2 },
            newText: `>${inner}</${tag}>`,
          },
        ],
        error: null,
      };
    }
    return {
      replacements: [{ range: { start, end: mapping.range.end }, newText: `>${inner}` }],
      error: null,
    };
  }

  const vr = entry.valueRange;
  if (!vr) return { replacements: [], error: 'not-found' };
  // Self-closing: valueRange zero-width на `/` – разворачиваем `/>` в пару тегов.
  if (vr.start === vr.end && text[vr.start] === '/') {
    const kr = entry.keyRange;
    if (!kr) return { replacements: [], error: 'not-found' };
    const tag = text.slice(kr.start, kr.end);
    return {
      replacements: [
        { range: { start: vr.start, end: vr.start + 2 }, newText: `>${inner}</${tag}>` },
      ],
      error: null,
    };
  }
  let { start, end } = vr;
  if (pretty && !isScalarValue(value) && !isEmptyContainer(value)) {
    // Пробелы вокруг старого содержимого входят в замену.
    while (/\s/.test(text[start - 1] ?? '')) start--;
    while (/\s/.test(text[end] ?? '')) end++;
  }
  return { replacements: [{ range: { start, end }, newText: inner }], error: null };
}

function serializeInner(
  entry: AstEntryNode,
  value: EditValue,
  rule: Rule | null,
  indent: number,
  unit: number,
  eol: string,
  pretty: boolean,
  mapping: AstMappingNode | null,
): string {
  if (isScalarValue(value)) return dumpXmlText(value);
  if (isEmptyContainer(value)) return '';
  const inner = containerInner(
    String(entry.key.value),
    value,
    rule,
    indent,
    unit,
    eol,
    pretty,
    mapping ? groupBaseOf(mapping) : null,
  );
  // Блочная запись: дети с новой строки, закрывающий тег на отступе родителя.
  return pretty ? `${eol}${inner}${pad(indent)}` : inner;
}

/** Новый ключ: группа повторных тегов (key = base+цифры, base есть у родителя)
 *  или обычная вставка в порядок схемы. */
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

  const children = childEntries(mapping);
  const parentRule = ctx.schema ? ruleAt(ctx.schema, op.path.slice(0, -1)) : null;

  // Группа повторных тегов: суффикс парсер выдаёт по числу ключей родителя до
  // позиции вставки – элемент с суффиксом D встаёт после D ключей. База – ключ
  // без хвостовых цифр (суффикс может быть многозначным: item10, item11, …).
  const base = key.replace(/\d+$/, '');
  if (base !== '' && base !== key && mapping.entries.some((e) => String(e.key.value) === base)) {
    const suffix = parseInt(key.slice(base.length), 10);
    return insertElement(
      text,
      mapping,
      children,
      base,
      Math.min(suffix, children.length),
      itemRuleOf(parentRule),
      op,
      ctx,
      unit,
    );
  }

  const order = ctx.schema ? orderKeys(parentRule) : null;
  const idx = order && order.includes(key) ? order.indexOf(key) : -1;
  let before: AstEntryNode | null = null;
  if (order && idx >= 0) {
    for (const e of children) {
      const si = order.indexOf(String(e.key.value));
      if (si !== -1 && si > idx) {
        before = e;
        break;
      }
    }
  }
  return insertElement(
    text,
    mapping,
    children,
    key,
    before ? children.indexOf(before) : children.length,
    parentRule ? resolveRule(parentRule, key) : null,
    op,
    ctx,
    unit,
  );
}

/** Вставка элемента `<tag>` в позицию `at` (до children[at], иначе в конец). */
function insertElement(
  text: string,
  mapping: AstMappingNode,
  children: AstEntryNode[],
  tag: string,
  at: number,
  rule: Rule | null,
  op: SetOp,
  ctx: OpContext,
  unit: number,
): OpOutcome {
  const before = at < children.length ? children[at] : null;
  const ref = before ?? children[children.length - 1];

  if (!ref) {
    // Пустое содержимое (mapping только с атрибутами): вставка в открывающий тег.
    return insertIntoEmptyContent(text, mapping, tag, op, ctx, unit);
  }

  const pretty = isOwnLine(text, ref.range.start, ref.range.end);
  const indent = columnOf(text, ref.range.start);
  const el = elementText(tag, op.value, indent, unit, ctx.eol, rule, pretty);

  if (before) {
    const pos = pretty ? lineStartOf(text, before.range.start) : before.range.start;
    const newText = pretty ? `${pad(indent)}${el}${ctx.eol}` : el;
    return { replacements: [{ range: { start: pos, end: pos }, newText }], error: null };
  }

  // В конец: после строки последнего элемента (или инлайн – сразу за ним).
  if (!pretty) {
    return {
      replacements: [{ range: { start: ref.range.end, end: ref.range.end }, newText: el }],
      error: null,
    };
  }
  const pos = lineEndWithNewline(text, ref.range.end);
  let insertion = `${pad(indent)}${el}${ctx.eol}`;
  if (pos > 0 && text[pos - 1] !== '\n') insertion = `${ctx.eol}${insertion}`;
  return { replacements: [{ range: { start: pos, end: pos }, newText: insertion }], error: null };
}

/** Вставка в пустое содержимое (атрибутный элемент; self-closing разворачивается). */
function insertIntoEmptyContent(
  text: string,
  mapping: AstMappingNode,
  tag: string,
  op: SetOp,
  ctx: OpContext,
  unit: number,
): OpOutcome {
  const entry = mapping.parent;
  if (!entry || entry.kind !== 'entry') return { replacements: [], error: 'not-found' };
  const kr = entry.keyRange;
  if (!kr) return { replacements: [], error: 'not-found' };
  const elemTag = text.slice(kr.start, kr.end);
  const indent = columnOf(text, entry.range.start) + unit;
  const el = elementText(tag, op.value, indent, unit, ctx.eol, null, false);

  if (mapping.range.start === mapping.range.end && text[mapping.range.start] === '/') {
    return {
      replacements: [
        {
          range: { start: mapping.range.start, end: mapping.range.start + 2 },
          newText: `>${el}</${elemTag}>`,
        },
      ],
      error: null,
    };
  }
  return {
    replacements: [
      { range: { start: mapping.range.start, end: mapping.range.start }, newText: el },
    ],
    error: null,
  };
}

/** Удаление записи: элемент – строкой (если он на своей строке), атрибут – с пробелом. */
function removeTarget(text: string, target: ResolvedTarget): OpOutcome {
  if (target.kind === 'missing-key' || target.kind === 'append-seq') {
    return { replacements: [], error: 'not-found' };
  }
  const { node, entry } = target;
  if (!entry) return { replacements: [], error: 'not-found' };

  if (isAttrEntry(entry)) {
    // После атрибута: следующий атрибут – удаляем атрибут с хвостовым пробелом;
    // иначе (конец/дети/`>`) – удаляем с предшествующим пробелом.
    let end = entry.range.end;
    while (end < text.length && /\s/.test(text[end])) end++;
    const next = text[end];
    if (next !== undefined && next !== '<' && next !== '>' && next !== '/') {
      return {
        replacements: [{ range: { start: entry.range.start, end }, newText: '' }],
        error: null,
      };
    }
    let start = entry.range.start;
    while (start > 0 && /\s/.test(text[start - 1])) start--;
    return { replacements: [{ range: { start, end: entry.range.end }, newText: '' }], error: null };
  }

  if (isOwnLine(text, entry.range.start, entry.range.end)) {
    return {
      replacements: [
        {
          range: {
            start: lineStartOf(text, entry.range.start),
            end: lineEndWithNewline(text, entry.range.end),
          },
          newText: '',
        },
      ],
      error: null,
    };
  }
  return {
    replacements: [{ range: { start: entry.range.start, end: entry.range.end }, newText: '' }],
    error: null,
  };
}

/* ---------------------------------------------------------------- вход */

/**
 * `applyEdits` для XML: парсит `parseXml`, версия – из документа
 * (`zabbix_export.version`), порядок ключей и дефолты – из `schemas/<версия>.json`.
 */
export function applyEditsXml(text: string, ops: EditOp[], opts: EditOptions = {}): EditResult {
  const { document, errors } = parseXml(text);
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
