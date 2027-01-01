/**
 * Ядро формы: связь узла модели с текстом.
 *
 * Текст – единственная модель данных: форма читает значения объекта по пути в
 * документе (`EditPath`, контракт), а правки формы превращаются в
 * операции `applyEdits`. Модуль не зависит от vscode API.
 *
 * `locateObjects` повторяет обход структуры `buildModel` (контракт T1) и для
 * каждого объекта возвращает: стабильный `nodeId` (совпадает с ID узла модели),
 * `editPath` (путь к объекту от корня документа – для `applyEdits`), `value`
 * (объект как обычное JS-значение) и полный охват в тексте (для выбора узла по
 * курсору). Обход намеренно дублирует T1, чтобы не менять контракт модели.
 */
import type { AstMappingNode, AstNode, AstScalarNode, AstSequenceNode } from '../../contracts/ast';
import type { EditOp, EditPath } from '../../contracts/edit';
import type { FormLayout, FormRow, FormValue } from '../../contracts/view';
import { parseDocument } from '../document';

function isMapping(node: AstNode): node is AstMappingNode {
  return node.kind === 'mapping';
}

function isSequence(node: AstNode): node is AstSequenceNode {
  return node.kind === 'sequence';
}

function isScalar(node: AstNode): node is AstScalarNode {
  return node.kind === 'scalar';
}

function scalarString(node: AstNode): string {
  if (isScalar(node) && node.value !== null) return String(node.value);
  return '';
}

function entryKeyString(entry: { key: AstScalarNode }): string {
  return scalarString(entry.key);
}

function findEntryValue(mapping: AstMappingNode, key: string): AstNode | null {
  for (const entry of mapping.entries) {
    if (entryKeyString(entry) === key) return entry.value;
  }
  return null;
}

/**
 * Последовательность по ключу с сегментами пути (X2c): sequence – индекс
 * (YAML/JSON), mapping – ключ записи (XML: `item`, `item1`, …).
 */
interface SeqEntry {
  node: AstNode;
  seg: string | number;
}

function findSequenceEntries(mapping: AstMappingNode, key: string): SeqEntry[] {
  const ref = findEntryValue(mapping, key);
  if (!ref) return [];
  if (isSequence(ref)) return ref.items.map((node, i) => ({ node, seg: i }));
  if (isMapping(ref)) return ref.entries.map((e) => ({ node: e.value, seg: entryKeyString(e) }));
  return [];
}

/** ID объекта: UUID из поля `uuid`, иначе `тип:шаблон:ключ` (как в T1). */
function objectId(kind: string, templateId: string, item: AstNode): string {
  if (isMapping(item)) {
    const uuid = findEntryValue(item, 'uuid');
    if (uuid && isScalar(uuid) && typeof uuid.value === 'string' && uuid.value) {
      return uuid.value;
    }
  }
  return `${kind}:${templateId}:${objectName(item)}`;
}

/** Имя объекта: `name`, иначе `template`, иначе `expression`. */
function objectName(item: AstNode): string {
  if (!isMapping(item)) return '';
  for (const key of ['name', 'template', 'expression']) {
    const ref = findEntryValue(item, key);
    if (ref && isScalar(ref) && ref.value !== null) return String(ref.value);
  }
  return '';
}

/** Привязка корневого триггера к шаблону по `/Имя/` в `expression` (как в T1). */
function linkRootTrigger(
  trigger: AstNode,
  templates: { id: string; names: string[] }[],
): string | null {
  if (!isMapping(trigger)) return null;
  const exprRef = findEntryValue(trigger, 'expression');
  if (!exprRef || !isScalar(exprRef) || typeof exprRef.value !== 'string') return null;
  for (const t of templates) {
    for (const name of t.names) {
      if (name && exprRef.value.includes(`/${name}/`)) return t.id;
    }
  }
  return null;
}

/** AST → обычное JS-значение (`FormValue`). */
/** Имя элемента XML-списка: `<tags><tag/>…`, исключения – не по правилу «минус s». */
const XML_ITEM: Record<string, string> = {
  dependencies: 'dependency',
  preprocessing: 'step',
  httptests: 'httptest',
  posts: 'post_field',
};

export const xmlItemName = (key: string): string => XML_ITEM[key] ?? key.replace(/s$/, '');

/** Списки, чей пустой XML-элемент (`<tags/>`) – пустой список, а не пустая строка. */
const XML_LISTS = new Set(
  'tags macros valuemaps mappings dependencies preprocessing headers query_fields conditions overrides operations templates groups'.split(
    ' ',
  ),
);

export function astToFormValue(node: AstNode, key = '', xml = false): FormValue {
  switch (node.kind) {
    case 'scalar':
      return xml && XML_LISTS.has(key) && (node.value === '' || node.value === null)
        ? []
        : node.value;
    case 'sequence':
      return node.items.map((item) => astToFormValue(item, '', xml));
    case 'mapping': {
      // XML: парсер отдаёт повторные теги ключами `tag`, `tag1`, … – это список.
      const item = xmlItemName(key);
      if (
        item !== key &&
        node.entries.length > 0 &&
        node.entries.every((e) => String(e.key.value).replace(/\d+$/, '') === item)
      ) {
        return node.entries.map((e) => astToFormValue(e.value, '', xml));
      }
      const o: Record<string, FormValue> = {};
      for (const e of node.entries)
        o[String(e.key.value)] = astToFormValue(e.value, String(e.key.value), xml);
      return o;
    }
    default:
      return null;
  }
}

/** Объект, найденный в тексте: ID модели + путь для правок + значение + охват. */
export interface LocatedObject {
  nodeId: string;
  kind: string;
  editPath: EditPath;
  value: FormValue;
  range: { start: number; end: number };
}

type Push = (nodeId: string, kind: string, editPath: EditPath, valueNode: AstNode) => void;

function walkLld(
  lldRef: AstNode,
  lldPath: EditPath,
  tplId: string,
  push: Push,
  added: Set<string>,
): void {
  const lldId = objectId('lld', tplId, lldRef);
  if (!added.has(lldId)) {
    added.add(lldId);
    push(lldId, 'lld', lldPath, lldRef);
  }
  if (!isMapping(lldRef)) return;

  const sections: [string, string, string][] = [
    ['item_prototypes', 'item-prototype', 'Item prototypes'],
    ['trigger_prototypes', 'trigger-prototype', 'Trigger prototypes'],
    ['host_prototypes', 'host-prototype', 'Host prototypes'],
  ];
  for (const [key, kind] of sections) {
    const refs = findSequenceEntries(lldRef, key);
    for (const { node: ref, seg } of refs) {
      const id = objectId(kind, tplId, ref);
      if (added.has(id)) continue;
      added.add(id);
      push(id, kind, [...lldPath, key, seg], ref);
    }
  }

  // Триггеры прототипов, записанные внутри прототипа item.
  for (const item of findSequenceEntries(lldRef, 'item_prototypes')) {
    if (!isMapping(item.node)) continue;
    for (const { node: ref, seg } of findSequenceEntries(item.node, 'trigger_prototypes')) {
      const id = objectId('trigger-prototype', tplId, ref);
      if (added.has(id)) continue;
      added.add(id);
      const path = [...lldPath, 'item_prototypes', item.seg, 'trigger_prototypes', seg];
      push(id, 'trigger-prototype', path, ref);
    }
  }

  const discRefs = findSequenceEntries(lldRef, 'discovery_prototypes');
  for (const { node: ref, seg } of discRefs) {
    const discId = objectId('discovery-prototype', tplId, ref);
    if (!added.has(discId)) {
      added.add(discId);
      push(discId, 'discovery-prototype', [...lldPath, 'discovery_prototypes', seg], ref);
    }
    walkLld(ref, [...lldPath, 'discovery_prototypes', seg], tplId, push, added);
  }
}

/**
 * Все объекты файла с путями для правок. Порядок и ID совпадают с `buildModel`
 * (T1); `editPath` указывает фактическое местоположение объекта в документе
 * (корневые триггеры – в `zabbix_export.triggers`, триггеры шаблона – в его
 * `triggers`).
 */
export function locateObjects(text: string, format?: 'yaml' | 'xml' | 'json'): LocatedObject[] {
  const info = parseDocument(text, format);
  const version = info.version;
  const root = info.document.root;
  const out: LocatedObject[] = [];
  const isXml = text.trimStart().startsWith('<');
  const added = new Set<string>();

  const exportNode = isMapping(root) ? findEntryValue(root, 'zabbix_export') : null;
  if (!exportNode || !isMapping(exportNode)) return out;

  const push: Push = (nodeId, kind, editPath, valueNode) => {
    out.push({
      nodeId,
      kind,
      editPath,
      value: astToFormValue(valueNode, '', isXml),
      range: { start: valueNode.range.start, end: valueNode.range.end },
    });
  };

  const templates: { id: string; names: string[] }[] = [];
  const tplRefs = findSequenceEntries(exportNode, 'templates');
  for (const { node: tplRef, seg } of tplRefs) {
    const tplId = objectId('template', '', tplRef);
    const tplPath: EditPath = ['zabbix_export', 'templates', seg];
    if (!added.has(tplId)) {
      added.add(tplId);
      push(tplId, 'template', tplPath, tplRef);
    }
    const names = new Set<string>();
    if (isMapping(tplRef)) {
      for (const key of ['name', 'template']) {
        const ref = findEntryValue(tplRef, key);
        if (ref && isScalar(ref) && ref.value !== null) names.add(String(ref.value));
      }
    }
    templates.push({ id: tplId, names: [...names] });
    if (!isMapping(tplRef)) continue;

    // Items + триггеры айтемов
    const itemsRefs = findSequenceEntries(tplRef, 'items');
    for (const { node: itemRef, seg: itemSeg } of itemsRefs) {
      const itemId = objectId('item', tplId, itemRef);
      if (!added.has(itemId)) {
        added.add(itemId);
        push(itemId, 'item', [...tplPath, 'items', itemSeg], itemRef);
      }
      if (!isMapping(itemRef)) continue;
      const itemTriggers = findSequenceEntries(itemRef, 'triggers');
      for (const { node: trigRef, seg: trigSeg } of itemTriggers) {
        const trigId = objectId('trigger', tplId, trigRef);
        if (added.has(trigId)) continue;
        added.add(trigId);
        push(trigId, 'trigger', [...tplPath, 'items', itemSeg, 'triggers', trigSeg], trigRef);
      }
    }

    // Триггеры самого шаблона (ключ `triggers` в mapping шаблона)
    const tplTriggers = findSequenceEntries(tplRef, 'triggers');
    for (const { node: trigRef, seg: trigSeg } of tplTriggers) {
      const trigId = objectId('trigger', tplId, trigRef);
      if (added.has(trigId)) continue;
      added.add(trigId);
      push(trigId, 'trigger', [...tplPath, 'triggers', trigSeg], trigRef);
    }

    // LLD
    const lldRefs = findSequenceEntries(tplRef, 'discovery_rules');
    for (const { node: lldRef, seg: lldSeg } of lldRefs) {
      walkLld(lldRef, [...tplPath, 'discovery_rules', lldSeg], tplId, push, added);
    }
  }

  // Корневые triggers файла (фактически в `zabbix_export.triggers`)
  const rootTriggers = findSequenceEntries(exportNode, 'triggers');
  for (const { node: trigRef, seg: trigSeg } of rootTriggers) {
    const trigId = objectId('trigger', '', trigRef);
    if (added.has(trigId)) continue;
    added.add(trigId);
    push(trigId, 'trigger', ['zabbix_export', 'triggers', trigSeg], trigRef);
  }

  // Value maps (только 5.0/5.2, где глобальные)
  if (version === '5.0' || version === '5.2') {
    const vmRefs = findSequenceEntries(exportNode, 'value_maps');
    for (const { node: vmRef, seg: vmSeg } of vmRefs) {
      const vmId = objectId('valuemap', '', vmRef);
      if (added.has(vmId)) continue;
      added.add(vmId);
      push(vmId, 'valuemap', ['zabbix_export', 'value_maps', vmSeg], vmRef);
    }
  }

  return out;
}

/** Объект по ID модели (null – не найден, например после правок). */
export function locateObject(
  text: string,
  nodeId: string,
  format?: 'yaml' | 'xml' | 'json',
): LocatedObject | null {
  return locateObjects(text, format).find((o) => o.nodeId === nodeId) ?? null;
}

/**
 * Внутренний объект, чей полный охват содержит смещение (для выбора узла по
 * курсору). Возвращает `nodeId` объекта с наименьшим охватом; null – вне объектов.
 */
export function nodeAtOffset(
  text: string,
  offset: number,
  format?: 'yaml' | 'xml' | 'json',
): string | null {
  let best: LocatedObject | null = null;
  for (const o of locateObjects(text, format)) {
    if (o.range.start <= offset && offset < o.range.end) {
      if (best === null || o.range.end - o.range.start < best.range.end - best.range.start) {
        best = o;
      }
    }
  }
  return best ? best.nodeId : null;
}

/** Значение по точечному пути внутри объекта (null – пути нет). */
export function valueAtPath(obj: FormValue, path: string): FormValue | undefined {
  return path.split('.').reduce<FormValue | undefined>((acc, key) => {
    if (acc === undefined || acc === null) return undefined;
    if (Array.isArray(acc)) return undefined;
    if (typeof acc === 'object') return (acc as Record<string, FormValue>)[key];
    return undefined;
  }, obj);
}

/**
 * Значения для формы: по каждому `path` раскладки (все вкладки) читается
 * значение объекта. Отсутствующий путь не записывается (как в контракте раскладок:
 * «отсутствующий путь – нет тега»).
 */
export function buildValues(layout: FormLayout, objectValue: FormValue): Record<string, FormValue> {
  const values: Record<string, FormValue> = {};
  const paths = new Set<string>();
  for (const tab of layout.tabs) {
    for (const section of tab.sections) {
      for (const row of section.rows) {
        if (row.path !== null) paths.add(row.path);
      }
    }
  }
  for (const p of paths) {
    const v = valueAtPath(objectValue, p);
    if (v !== undefined) values[p] = v;
  }
  return values;
}

/** Глубокое равенство значений формы. */
export function deepEqual(a: FormValue | undefined, b: FormValue | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a as Record<string, FormValue>);
    const kb = Object.keys(b as Record<string, FormValue>);
    if (ka.length !== kb.length) return false;
    return ka.every((k) =>
      deepEqual((a as Record<string, FormValue>)[k], (b as Record<string, FormValue>)[k]),
    );
  }
  return false;
}

/** Точечный путь формы → сегменты `EditPath`. */
export function pathSegments(path: string): EditPath {
  return path.split('.');
}

/**
 * Операции правок из черновика: для каждого пути, где текущее значение
 * отличается от исходного – `set`; путь удалён из формы – `remove`. Пути
 * относительны корня объекта (вызывающий добавляет `editPath` объекта).
 */
export function diffToOps(
  original: Record<string, FormValue>,
  current: Record<string, FormValue>,
): EditOp[] {
  const ops: EditOp[] = [];
  const allPaths = new Set<string>([...Object.keys(original), ...Object.keys(current)]);
  for (const p of allPaths) {
    const o = original[p];
    const c = current[p];
    if (deepEqual(o, c)) continue;
    if (c === undefined) {
      ops.push({ kind: 'remove', path: pathSegments(p) });
    } else {
      ops.push({ kind: 'set', path: pathSegments(p), value: c });
    }
  }
  return ops;
}

/**
 * `applyEdits` не создаёт промежуточные блоки: правки внутри отсутствующего
 * (`filter.conditions` при объекте без `filter`) объединяются в одну запись
 * всего блока. Пути `ops` – относительно `object`.
 */
export function createMissingParents(ops: EditOp[], object: FormValue): EditOp[] {
  const out: EditOp[] = [];
  const blocks = new Map<string, { [key: string]: FormValue }>();
  for (const op of ops) {
    let depth = 1;
    while (
      depth < op.path.length &&
      valueAtPath(object, op.path.slice(0, depth).join('.')) !== undefined
    ) {
      depth++;
    }
    if (depth === op.path.length) {
      out.push(op);
      continue;
    }
    if (op.kind !== 'set') continue; // удалять в отсутствующем блоке нечего
    const head = op.path.slice(0, depth);
    let block = blocks.get(head.join('.'));
    if (!block) {
      block = {};
      blocks.set(head.join('.'), block);
      out.push({ kind: 'set', path: head, value: block });
    }
    let target = block;
    const rest = op.path.slice(depth).map(String);
    for (const key of rest.slice(0, -1))
      target = (target[key] ??= {}) as { [key: string]: FormValue };
    target[rest.at(-1)!] = op.value;
  }
  return out;
}

/** Строки раскладки с путём (для маппинга контролов webview → путь). */
export function layoutRows(layout: FormLayout): FormRow[] {
  const rows: FormRow[] = [];
  for (const tab of layout.tabs) {
    for (const section of tab.sections) {
      rows.push(...section.rows);
    }
  }
  return rows;
}

/**
 * Диапазон значения по пути внутри объекта (для перехода от поля формы к
 * тексту). Нет такого ключа – диапазон самого глубокого найденного узла
 * (записи таблицы или объекта), `exact: false`.
 */
export function fieldRange(
  text: string,
  nodeId: string,
  path: string,
  format?: 'yaml' | 'xml' | 'json',
): { start: number; end: number; exact: boolean } | null {
  const located = locateObject(text, nodeId, format);
  if (!located) return null;
  let node: AstNode = parseDocument(text, format).document.root!;
  const segments = [...located.editPath, ...path.split('.')];
  let exact = true;
  for (const seg of segments) {
    const index = typeof seg === 'number' || /^\d+$/.test(seg) ? Number(seg) : null;
    let next: AstNode | null | undefined;
    if (isSequence(node)) next = index === null ? null : node.items[index];
    else if (isMapping(node)) {
      // XML: списки – mapping с ключами `tag`, `tag1`, …
      next =
        findEntryValue(node, String(seg)) ?? (index === null ? null : node.entries[index]?.value);
    }
    if (!next) {
      exact = false;
      break;
    }
    node = next;
  }
  return { start: node.range.start, end: node.range.end, exact };
}
