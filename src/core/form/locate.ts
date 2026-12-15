/**
 * Ядро формы (карточка F2): связь узла модели с текстом.
 *
 * Текст – единственная модель данных: форма читает значения объекта по пути в
 * документе (`EditPath`, контракт W1), а «Применить» превращает правки формы в
 * операции `applyEdits`. Модуль не зависит от vscode API.
 *
 * `locateObjects` повторяет обход структуры `buildModel` (контракт T1) и для
 * каждого объекта возвращает: стабильный `nodeId` (совпадает с ID узла модели),
 * `editPath` (путь к объекту от корня документа – для `applyEdits`), `value`
 * (объект как обычное JS-значение) и полный охват в тексте (для выбора узла по
 * курсору). Обход намеренно дублирует T1, чтобы не менять контракт модели.
 */
import type {
  AstMappingNode,
  AstNode,
  AstScalarNode,
  AstSequenceNode,
} from '../../../docs/contracts/ast';
import type { EditOp, EditPath } from '../../../docs/contracts/edit';
import type { FormLayout, FormRow, FormValue } from '../../../docs/contracts/view';
import { parseYaml } from '../parse/yaml';
import { detectVersion } from '../versions';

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

/** Последовательность по ключу: элементы sequence или значения mapping. */
function findSequence(mapping: AstMappingNode, key: string): AstNode[] {
  const ref = findEntryValue(mapping, key);
  if (!ref) return [];
  if (isSequence(ref)) return ref.items;
  if (isMapping(ref)) return ref.entries.map((e) => e.value);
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
export function astToFormValue(node: AstNode): FormValue {
  switch (node.kind) {
    case 'scalar':
      return node.value;
    case 'sequence':
      return node.items.map(astToFormValue);
    case 'mapping': {
      const o: Record<string, FormValue> = {};
      for (const e of node.entries) o[String(e.key.value)] = astToFormValue(e.value);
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
    const refs = findSequence(lldRef, key);
    for (let m = 0; m < refs.length; m++) {
      const ref = refs[m];
      const id = objectId(kind, tplId, ref);
      if (added.has(id)) continue;
      added.add(id);
      push(id, kind, [...lldPath, key, m], ref);
    }
  }

  const discRefs = findSequence(lldRef, 'discovery_prototypes');
  for (let m = 0; m < discRefs.length; m++) {
    const ref = discRefs[m];
    const discId = objectId('discovery-prototype', tplId, ref);
    if (!added.has(discId)) {
      added.add(discId);
      push(discId, 'discovery-prototype', [...lldPath, 'discovery_prototypes', m], ref);
    }
    walkLld(ref, [...lldPath, 'discovery_prototypes', m], tplId, push, added);
  }
}

/**
 * Все объекты файла с путями для правок. Порядок и ID совпадают с `buildModel`
 * (T1); `editPath` указывает фактическое местоположение объекта в документе
 * (корневые триггеры – в `zabbix_export.triggers`, триггеры шаблона – в его
 * `triggers`).
 */
export function locateObjects(text: string): LocatedObject[] {
  const { document } = parseYaml(text);
  const version = detectVersion(text);
  const root = document.root;
  const out: LocatedObject[] = [];
  const added = new Set<string>();

  const exportNode = isMapping(root) ? findEntryValue(root, 'zabbix_export') : null;
  if (!exportNode || !isMapping(exportNode)) return out;

  const push: Push = (nodeId, kind, editPath, valueNode) => {
    out.push({
      nodeId,
      kind,
      editPath,
      value: astToFormValue(valueNode),
      range: { start: valueNode.range.start, end: valueNode.range.end },
    });
  };

  const templates: { id: string; names: string[] }[] = [];
  const tplRefs = findSequence(exportNode, 'templates');
  for (let i = 0; i < tplRefs.length; i++) {
    const tplRef = tplRefs[i];
    const tplId = objectId('template', '', tplRef);
    const tplPath: EditPath = ['zabbix_export', 'templates', i];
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
    const itemsRefs = findSequence(tplRef, 'items');
    for (let j = 0; j < itemsRefs.length; j++) {
      const itemRef = itemsRefs[j];
      const itemId = objectId('item', tplId, itemRef);
      if (!added.has(itemId)) {
        added.add(itemId);
        push(itemId, 'item', [...tplPath, 'items', j], itemRef);
      }
      if (!isMapping(itemRef)) continue;
      const itemTriggers = findSequence(itemRef, 'triggers');
      for (let k = 0; k < itemTriggers.length; k++) {
        const trigRef = itemTriggers[k];
        const trigId = objectId('trigger', tplId, trigRef);
        if (added.has(trigId)) continue;
        added.add(trigId);
        push(trigId, 'trigger', [...tplPath, 'items', j, 'triggers', k], trigRef);
      }
    }

    // Триггеры самого шаблона (ключ `triggers` в mapping шаблона)
    const tplTriggers = findSequence(tplRef, 'triggers');
    for (let k = 0; k < tplTriggers.length; k++) {
      const trigRef = tplTriggers[k];
      const trigId = objectId('trigger', tplId, trigRef);
      if (added.has(trigId)) continue;
      added.add(trigId);
      push(trigId, 'trigger', [...tplPath, 'triggers', k], trigRef);
    }

    // LLD
    const lldRefs = findSequence(tplRef, 'discovery_rules');
    for (let l = 0; l < lldRefs.length; l++) {
      walkLld(lldRefs[l], [...tplPath, 'discovery_rules', l], tplId, push, added);
    }
  }

  // Корневые triggers файла (фактически в `zabbix_export.triggers`)
  const rootTriggers = findSequence(exportNode, 'triggers');
  for (let k = 0; k < rootTriggers.length; k++) {
    const trigRef = rootTriggers[k];
    const trigId = objectId('trigger', '', trigRef);
    if (added.has(trigId)) continue;
    added.add(trigId);
    push(trigId, 'trigger', ['zabbix_export', 'triggers', k], trigRef);
  }

  // Value maps (только 5.0/5.2, где глобальные)
  if (version === '5.0' || version === '5.2') {
    const vmRefs = findSequence(exportNode, 'value_maps');
    for (let k = 0; k < vmRefs.length; k++) {
      const vmRef = vmRefs[k];
      const vmId = objectId('valuemap', '', vmRef);
      if (added.has(vmId)) continue;
      added.add(vmId);
      push(vmId, 'valuemap', ['zabbix_export', 'value_maps', k], vmRef);
    }
  }

  return out;
}

/** Объект по ID модели (null – не найден, например после правок). */
export function locateObject(text: string, nodeId: string): LocatedObject | null {
  return locateObjects(text).find((o) => o.nodeId === nodeId) ?? null;
}

/**
 * Внутренний объект, чей полный охват содержит смещение (для выбора узла по
 * курсору). Возвращает `nodeId` объекта с наименьшим охватом; null – вне объектов.
 */
export function nodeAtOffset(text: string, offset: number): string | null {
  let best: LocatedObject | null = null;
  for (const o of locateObjects(text)) {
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
 * значение объекта. Отсутствующий путь не записывается (как в контракте F1:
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
