/**
 * Каскадное удаление объектов шаблона (контракт `src/contracts/delete.ts`).
 *
 * План строится обходом документа и индексами ссылок в духе `core/semantic`:
 * объект удаляется, только если без удалённого он невозможен (`master_item`,
 * `parent_discovery_rule`, выражения триггеров, графи без элементов); иначе
 * снимается сама ссылка (`dependencies`, `valuemap`, элементы графиков и осей,
 * поля виджетов, элементы экранов, связанные шаблоны). Формулы вычисляемых
 * айтемов только перечисляются – импорт их не разрешает.
 *
 * Поведение сверено с `deleteForce` в `CItem.php`, `CDiscoveryRule.php`,
 * `CDiscoveryRulePrototype.php`, `CTriggerManager::delete`, `CValueMap::delete`
 * и `CTemplate::delete` (коммит `zabbix.lock`). Модуль не зависит от vscode API
 * и не мутирует вход.
 */
import type {
  DeleteModificationKind,
  DeleteObjectKind,
  DeletePlan,
  DeletePlanEntry,
  DeletePlanFormula,
  DeletePlanModification,
  DeleteTarget,
} from '../../contracts/delete';
import type { EditOp, EditPath } from '../../contracts/edit';
import type { RefRange } from '../../contracts/refs';
import type { ValueMapNode, ValueNode } from '../../contracts/diagnostics';
import { fullExpression } from '../form/dependencies';
import { parseDocument } from '../document';
import { valueFromAst } from '../rules/ast';
import { asMap, fieldList, fieldNode, fieldString, rangeOf } from '../semantic/node';
import { extractExpressionRefs } from '../semantic/expressions';

/* ------------------------------------------------------------------ типы */

type ObjKind =
  | 'template'
  | 'host'
  | 'item'
  | 'item_prototype'
  | 'lld'
  | 'trigger'
  | 'trigger_prototype'
  | 'host_prototype'
  | 'graph'
  | 'graph_prototype'
  | 'dashboard'
  | 'valuemap';

const ITEM_KINDS = new Set<ObjKind>(['item', 'item_prototype', 'lld']);

/** Место ссылки на айтем/граф: элемент списка или поле-карта. */
interface RefSite {
  isGraph: boolean;
  host: string;
  key: string;
  name: string;
  editPath: EditPath;
  range: RefRange;
}

/** Запись `dependencies` триггера. */
interface DepEntry {
  name: string;
  expression: string;
  recovery: string;
  editPath: EditPath;
  range: RefRange;
}

/** Запись связанного шаблона (`templates` у шаблона/хоста/прототипа/операции). */
interface LinkedEntry {
  name: string;
  editPath: EditPath;
  range: RefRange;
}

interface OwnerSite {
  /** Имя объекта-владельца (для диалога). */
  owner: string;
  site: RefSite;
}

interface DelObj {
  id: string;
  kind: ObjKind;
  /** Отображаемое имя (label дерева). */
  name: string;
  /** Владелец (шаблон/хост); '' – глобальный объект. */
  host: string;
  /** Имена шаблона/хоста (`name` + `template`) – привязка корневых триггеров. */
  names: string[];
  editPath: EditPath;
  range: RefRange;
  key?: string;
  masterKey?: string;
  vmName?: string;
  vmRange?: RefRange;
  calc?: boolean;
  formulaText?: string;
  expression?: string;
  recovery?: string;
  deps?: DepEntry[];
  gitems?: RefSite[];
  /** Хосты графа (прототип – один; корневой – из элементов). */
  hosts?: Set<string>;
  ymin?: RefSite;
  ymax?: RefSite;
  parentKey?: string;
  /** Ссылки на айтемы из выражения (триггеры). */
  itemRefs?: Set<string>;
  /** Ссылки на айтемы из формулы (вычисляемые айтемы). */
  formulaRefs?: Set<string>;
}

interface Table {
  objects: DelObj[];
  byId: Map<string, DelObj>;
  triggers: DelObj[];
  calculated: DelObj[];
  graphs: DelObj[];
  itemsWithVm: DelObj[];
  /** host\0key → зависимые объекты (`master_item`). */
  byMaster: Map<string, DelObj[]>;
  /** host\0key → вложенные прототипы LLD (`parent_discovery_rule`). */
  byParent: Map<string, DelObj[]>;
  /** id контейнера → айтем-объекты внутри. */
  containerItems: Map<string, DelObj[]>;
  rootTriggers: DelObj[];
  widgetSites: OwnerSite[];
  screenSites: OwnerSite[];
  linkedSites: (LinkedEntry & { owner: string })[];
  /** JSON(listPath) → длина списка (для снятия ключа при пустом списке). */
  listLengths: Map<string, number>;
}

/* ------------------------------------------------------------- аксессоры */

function isMap(node: ValueNode | undefined): node is ValueMapNode {
  return node !== undefined && node.kind === 'map';
}

function str(node: ValueNode | undefined): string {
  if (node !== undefined && node.kind === 'scalar' && node.value !== null) {
    return String(node.value);
  }
  return '';
}

function fieldStr(map: ValueMapNode, key: string): string {
  return str(map.entries.get(key));
}

function rng(node: ValueNode | undefined): RefRange {
  return rangeOf(node) ?? { start: 0, end: 0 };
}

function itemKey(host: string, key: string): string {
  return `${host}\u0000${key}`;
}

/** Имя объекта: `name`, иначе `template`, иначе `expression` (как в T1). */
function objectName(map: ValueMapNode): string {
  for (const key of ['name', 'template', 'expression']) {
    const node = map.entries.get(key);
    if (node !== undefined && node.kind === 'scalar' && node.value !== null) {
      return String(node.value);
    }
  }
  return '';
}

/** ID объекта: UUID, иначе `тип:шаблон:имя` (схема T1/`locateObjects`). */
function objectId(kind: string, templateId: string, map: ValueMapNode): string {
  const uuid = map.entries.get('uuid');
  if (
    uuid !== undefined &&
    uuid.kind === 'scalar' &&
    typeof uuid.value === 'string' &&
    uuid.value !== ''
  ) {
    return uuid.value;
  }
  return `${kind}:${templateId}:${objectName(map)}`;
}

/* ---------------------------------------------------------------- обход */

class Walker {
  table: Table = {
    objects: [],
    byId: new Map(),
    triggers: [],
    calculated: [],
    graphs: [],
    itemsWithVm: [],
    byMaster: new Map(),
    byParent: new Map(),
    containerItems: new Map(),
    rootTriggers: [],
    widgetSites: [],
    screenSites: [],
    linkedSites: [],
    listLengths: new Map(),
  };

  constructor(
    private text: string,
    private version: string,
  ) {}

  private add(obj: DelObj): void {
    this.table.objects.push(obj);
    if (!this.table.byId.has(obj.id)) {
      this.table.byId.set(obj.id, obj);
    }
  }

  private listOf(map: ValueMapNode, key: string, path: EditPath): ValueNode[] {
    const items = fieldList(map, key);
    this.table.listLengths.set(JSON.stringify([...path, key]), items.length);
    return items;
  }

  private pushLinked(
    map: ValueMapNode,
    field: string,
    path: EditPath,
    owner: string,
  ): LinkedEntry[] {
    const entries = this.listOf(map, field, path).map((node, j) => ({
      name: isMap(node) ? fieldStr(node, 'name') : '',
      editPath: [...path, field, j] as EditPath,
      range: rng(node),
    }));
    for (const e of entries) {
      this.table.linkedSites.push({ ...e, owner });
    }
    return entries;
  }

  /** Ссылки на айтемы из поля-выражения/формулы (как `core/semantic`: исходный контент). */
  private exprRefs(
    map: ValueMapNode,
    field: string,
    host: string,
    lldmacros: boolean,
    calculated: boolean,
  ): Set<string> {
    const node = fieldNode(map, field);
    const range = rangeOf(node);
    const out = new Set<string>();
    if (range === null) {
      return out;
    }
    const raw = this.text.slice(range.start, range.end);
    for (const ref of extractExpressionRefs(raw, range, {
      host,
      lldmacros,
      calculated,
      version: this.version,
    })) {
      if (ref.target.kind === 'item') {
        out.add(itemKey(ref.target.host, ref.target.key));
      }
    }
    return out;
  }

  private masterKey(map: ValueMapNode): string | undefined {
    const master = asMap(fieldNode(map, 'master_item'));
    if (master === null) {
      return undefined;
    }
    const key = fieldStr(master, 'key');
    return key === '' ? undefined : key;
  }

  private valuemapRef(map: ValueMapNode): { name: string; range: RefRange } | undefined {
    const vm = asMap(fieldNode(map, 'valuemap'));
    if (vm === null) {
      return undefined;
    }
    const name = fieldStr(vm, 'name');
    if (name === '') {
      return undefined;
    }
    return { name, range: rng(fieldNode(map, 'valuemap')) };
  }

  private addItem(map: ValueMapNode, path: EditPath, tplId: string, host: string): void {
    const key = fieldStr(map, 'key');
    const type = fieldStr(map, 'type');
    const calc = type === 'CALCULATED';
    const vm = this.valuemapRef(map);
    const obj: DelObj = {
      id: objectId('item', tplId, map),
      kind: 'item',
      name: objectName(map),
      host,
      names: [],
      editPath: path,
      range: rng(map),
      key,
      masterKey: this.masterKey(map),
      vmName: vm?.name,
      vmRange: vm?.range,
      calc,
    };
    if (calc) {
      obj.formulaText = fieldStr(map, 'params');
      obj.formulaRefs = this.exprRefs(map, 'params', host, false, true);
      this.table.calculated.push(obj);
    }
    if (vm !== undefined) {
      this.table.itemsWithVm.push(obj);
    }
    if (obj.masterKey !== undefined) {
      const list = this.table.byMaster.get(itemKey(host, obj.masterKey)) ?? [];
      list.push(obj);
      this.table.byMaster.set(itemKey(host, obj.masterKey), list);
    }
    this.add(obj);

    // триггеры внутри айтема
    this.triggerList(
      fieldList(map, 'triggers'),
      [...path, 'triggers'],
      tplId,
      host,
      false,
      fieldStr(map, 'key'),
    );
  }

  private itemPrototype(map: ValueMapNode, path: EditPath, tplId: string, host: string): void {
    const key = fieldStr(map, 'key');
    const type = fieldStr(map, 'type');
    const calc = type === 'CALCULATED';
    const vm = this.valuemapRef(map);
    const obj: DelObj = {
      id: objectId('item-prototype', tplId, map),
      kind: 'item_prototype',
      name: objectName(map),
      host,
      names: [],
      editPath: path,
      range: rng(map),
      key,
      masterKey: this.masterKey(map),
      vmName: vm?.name,
      vmRange: vm?.range,
      calc,
    };
    if (calc) {
      obj.formulaText = fieldStr(map, 'params');
      obj.formulaRefs = this.exprRefs(map, 'params', host, true, true);
      this.table.calculated.push(obj);
    }
    if (vm !== undefined) {
      this.table.itemsWithVm.push(obj);
    }
    if (obj.masterKey !== undefined) {
      const list = this.table.byMaster.get(itemKey(host, obj.masterKey)) ?? [];
      list.push(obj);
      this.table.byMaster.set(itemKey(host, obj.masterKey), list);
    }
    this.add(obj);

    this.triggerList(
      fieldList(map, 'trigger_prototypes'),
      [...path, 'trigger_prototypes'],
      tplId,
      host,
      true,
      key,
    );
  }

  private triggerList(
    nodes: ValueNode[],
    path: EditPath,
    tplId: string,
    host: string,
    isProto: boolean,
    /** Ключ элемента, внутри которого лежат триггеры. */
    itemKey?: string,
  ): void {
    this.table.listLengths.set(JSON.stringify(path), nodes.length);
    for (let k = 0; k < nodes.length; k++) {
      const node = nodes[k];
      if (!isMap(node)) {
        continue;
      }
      const kind: ObjKind = isProto ? 'trigger_prototype' : 'trigger';
      const idKind = isProto ? 'trigger-prototype' : 'trigger';
      const full = (field: string): string => {
        const value = fieldStr(node, field);
        return itemKey === undefined ? value : fullExpression(value, host, itemKey);
      };
      const expression = full('expression');
      const recovery = full('recovery_expression');
      const deps = this.listOf(node, 'dependencies', [...path, k]).map((depNode, d) => {
        const dep = asMap(depNode);
        return {
          name: dep !== null ? fieldStr(dep, 'name') : '',
          expression: dep !== null ? fieldStr(dep, 'expression') : '',
          recovery: dep !== null ? fieldStr(dep, 'recovery_expression') : '',
          editPath: [...path, k, 'dependencies', d] as EditPath,
          range: rng(depNode),
        };
      });
      const obj: DelObj = {
        id: objectId(idKind, tplId, node),
        kind,
        name:
          fieldStr(node, 'name') !== '' ? fieldStr(node, 'name') : fieldStr(node, 'description'),
        host,
        names: [],
        editPath: [...path, k],
        range: rng(node),
        expression,
        recovery,
        deps: deps.length > 0 ? deps : undefined,
        itemRefs: this.exprRefs(node, 'expression', host, isProto, false),
      };
      const recRefs = this.exprRefs(node, 'recovery_expression', host, isProto, false);
      for (const r of recRefs) {
        obj.itemRefs!.add(r);
      }
      this.table.triggers.push(obj);
      this.add(obj);
    }
  }

  private lld(map: ValueMapNode, path: EditPath, tplId: string, host: string): void {
    const key = fieldStr(map, 'key');
    const parent = asMap(fieldNode(map, 'parent_discovery_rule'));
    const parentKey = parent !== null ? fieldStr(parent, 'key') : '';
    const obj: DelObj = {
      id: objectId('lld', tplId, map),
      kind: 'lld',
      name: objectName(map),
      host,
      names: [],
      editPath: path,
      range: rng(map),
      key,
      masterKey: this.masterKey(map),
      parentKey: parentKey === '' ? undefined : parentKey,
    };
    if (obj.masterKey !== undefined) {
      const list = this.table.byMaster.get(itemKey(host, obj.masterKey)) ?? [];
      list.push(obj);
      this.table.byMaster.set(itemKey(host, obj.masterKey), list);
    }
    if (obj.parentKey !== undefined) {
      const list = this.table.byParent.get(itemKey(host, obj.parentKey)) ?? [];
      list.push(obj);
      this.table.byParent.set(itemKey(host, obj.parentKey), list);
    }
    this.add(obj);

    const protos = this.listOf(map, 'item_prototypes', path);
    for (let i = 0; i < protos.length; i++) {
      const proto = protos[i];
      if (isMap(proto)) {
        this.itemPrototype(proto, [...path, 'item_prototypes', i], tplId, host);
      }
    }
    this.triggerList(
      fieldList(map, 'trigger_prototypes'),
      [...path, 'trigger_prototypes'],
      tplId,
      host,
      true,
    );
    this.graphList(
      fieldList(map, 'graph_prototypes'),
      [...path, 'graph_prototypes'],
      host,
      'graph_prototype',
    );
    this.hostPrototypes(
      fieldList(map, 'host_prototypes'),
      [...path, 'host_prototypes'],
      tplId,
      host,
    );

    // вложенные прототипы правил (формат T1: `discovery_prototypes`)
    const nested = this.listOf(map, 'discovery_prototypes', path);
    for (let i = 0; i < nested.length; i++) {
      const child = nested[i];
      if (isMap(child)) {
        this.nestedLld(child, [...path, 'discovery_prototypes', i], tplId, host, key);
      }
    }

    // связанные шаблоны в операциях overrides
    const overrides = this.listOf(map, 'overrides', path);
    for (let o = 0; o < overrides.length; o++) {
      const override = asMap(overrides[o]);
      if (override === null) {
        continue;
      }
      const operations = this.listOf(override, 'operations', [...path, 'overrides', o]);
      for (let p = 0; p < operations.length; p++) {
        const operation = asMap(operations[p]);
        if (operation === null) {
          continue;
        }
        this.pushLinked(
          operation,
          'templates',
          [...path, 'overrides', o, 'operations', p],
          objectName(map),
        );
      }
    }
  }

  /**
   * Вложенный прототип правила LLD (ID как `discovery-prototype` в дереве).
   * Родительская связь структурная (`discovery_prototypes` внутри правила);
   * `parentKey` – ключ родителя, если поля `parent_discovery_rule` нет.
   */
  private nestedLld(
    map: ValueMapNode,
    path: EditPath,
    tplId: string,
    host: string,
    parentKey: string,
  ): void {
    const key = fieldStr(map, 'key');
    const parent = asMap(fieldNode(map, 'parent_discovery_rule'));
    const explicitParent = parent !== null ? fieldStr(parent, 'key') : '';
    parentKey = explicitParent !== '' ? explicitParent : parentKey;
    const obj: DelObj = {
      id: objectId('discovery-prototype', tplId, map),
      kind: 'lld',
      name: objectName(map),
      host,
      names: [],
      editPath: path,
      range: rng(map),
      key,
      masterKey: this.masterKey(map),
      parentKey: parentKey === '' ? undefined : parentKey,
    };
    if (obj.masterKey !== undefined) {
      const list = this.table.byMaster.get(itemKey(host, obj.masterKey)) ?? [];
      list.push(obj);
      this.table.byMaster.set(itemKey(host, obj.masterKey), list);
    }
    if (obj.parentKey !== undefined) {
      const list = this.table.byParent.get(itemKey(host, obj.parentKey)) ?? [];
      list.push(obj);
      this.table.byParent.set(itemKey(host, obj.parentKey), list);
    }
    this.add(obj);

    const protos = this.listOf(map, 'item_prototypes', path);
    for (let i = 0; i < protos.length; i++) {
      const proto = protos[i];
      if (isMap(proto)) {
        this.itemPrototype(proto, [...path, 'item_prototypes', i], tplId, host);
      }
    }
    this.triggerList(
      fieldList(map, 'trigger_prototypes'),
      [...path, 'trigger_prototypes'],
      tplId,
      host,
      true,
    );
    this.graphList(
      fieldList(map, 'graph_prototypes'),
      [...path, 'graph_prototypes'],
      host,
      'graph_prototype',
    );
    this.hostPrototypes(
      fieldList(map, 'host_prototypes'),
      [...path, 'host_prototypes'],
      tplId,
      host,
    );
  }

  private hostPrototypes(nodes: ValueNode[], path: EditPath, tplId: string, host: string): void {
    this.table.listLengths.set(JSON.stringify(path), nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!isMap(node)) {
        continue;
      }
      const obj: DelObj = {
        id: objectId('host-prototype', tplId, node),
        kind: 'host_prototype',
        name: fieldStr(node, 'host') !== '' ? fieldStr(node, 'host') : objectName(node),
        host,
        names: [],
        editPath: [...path, i],
        range: rng(node),
      };
      this.pushLinked(node, 'templates', [...path, i], obj.name);
      this.add(obj);
    }
  }

  private graphList(
    nodes: ValueNode[],
    path: EditPath,
    fixedHost: string | undefined,
    type: 'graph' | 'graph_prototype',
  ): void {
    this.table.listLengths.set(JSON.stringify(path), nodes.length);
    for (let g = 0; g < nodes.length; g++) {
      const node = nodes[g];
      if (!isMap(node)) {
        continue;
      }
      const name = fieldStr(node, 'name');
      const gitems: RefSite[] = [];
      const itemNodes = this.listOf(node, 'graph_items', [...path, g]);
      for (let i = 0; i < itemNodes.length; i++) {
        const gi = asMap(itemNodes[i]);
        const item = gi !== null ? asMap(fieldNode(gi, 'item')) : null;
        if (item === null) {
          continue;
        }
        gitems.push({
          isGraph: false,
          host: fieldStr(item, 'host'),
          key: fieldStr(item, 'key'),
          name: '',
          editPath: [...path, g, 'graph_items', i],
          range: rng(itemNodes[i]),
        });
      }
      const axis = (field: 'ymin_item_1' | 'ymax_item_1'): RefSite | undefined => {
        const ax = asMap(fieldNode(node, field));
        if (ax === null) {
          return undefined;
        }
        const host = fieldStr(ax, 'host');
        const key = fieldStr(ax, 'key');
        if (host === '' && key === '') {
          return undefined;
        }
        return {
          isGraph: false,
          host,
          key,
          name: '',
          editPath: [...path, g, field],
          range: rng(fieldNode(node, field)),
        };
      };
      const hosts = new Set<string>();
      if (fixedHost !== undefined) {
        hosts.add(fixedHost);
      }
      for (const s of gitems) {
        hosts.add(s.host);
      }
      const ymin = axis('ymin_item_1');
      const ymax = axis('ymax_item_1');
      if (ymin !== undefined) {
        hosts.add(ymin.host);
      }
      if (ymax !== undefined) {
        hosts.add(ymax.host);
      }
      const kind: ObjKind = type === 'graph' ? 'graph' : 'graph_prototype';
      const obj: DelObj = {
        // ID уникальный по позиции: графы не узлы дерева, а имена графов
        // могут повторяться на разных хостах (коллизия ID – пропуск каскада)
        id: `${kind}:${JSON.stringify([...path, g])}`,
        kind,
        name,
        host: fixedHost ?? '',
        names: [],
        editPath: [...path, g],
        range: rng(node),
        gitems,
        hosts,
        ymin,
        ymax,
      };
      this.table.graphs.push(obj);
      this.add(obj);
    }
  }

  private dashboardList(nodes: ValueNode[], path: EditPath): void {
    this.table.listLengths.set(JSON.stringify(path), nodes.length);
    for (let d = 0; d < nodes.length; d++) {
      const node = nodes[d];
      if (!isMap(node)) {
        continue;
      }
      const name = fieldStr(node, 'name');
      const obj: DelObj = {
        id: `dashboard:${name}`,
        kind: 'dashboard',
        name,
        host: '',
        names: [],
        editPath: [...path, d],
        range: rng(node),
      };
      this.add(obj);

      const pages = this.listOf(node, 'pages', [...path, d]);
      for (let p = 0; p < pages.length; p++) {
        const page = asMap(pages[p]);
        if (page === null) {
          continue;
        }
        const widgets = this.listOf(page, 'widgets', [...path, d, 'pages', p]);
        for (let w = 0; w < widgets.length; w++) {
          const widget = asMap(widgets[w]);
          if (widget === null) {
            continue;
          }
          const fields = this.listOf(widget, 'fields', [...path, d, 'pages', p, 'widgets', w]);
          for (let f = 0; f < fields.length; f++) {
            const field = asMap(fields[f]);
            if (field === null) {
              continue;
            }
            const type = fieldStr(field, 'type');
            const value = asMap(fieldNode(field, 'value'));
            if (value === null) {
              continue;
            }
            const site: RefSite | null =
              type === 'ITEM' || type === 'ITEM_PROTOTYPE'
                ? {
                    isGraph: false,
                    host: fieldStr(value, 'host'),
                    key: fieldStr(value, 'key'),
                    name: '',
                    editPath: [...path, d, 'pages', p, 'widgets', w, 'fields', f],
                    range: rng(fields[f]),
                  }
                : type === 'GRAPH' || type === 'GRAPH_PROTOTYPE'
                  ? {
                      isGraph: true,
                      host: fieldStr(value, 'host'),
                      key: '',
                      name: fieldStr(value, 'name'),
                      editPath: [...path, d, 'pages', p, 'widgets', w, 'fields', f],
                      range: rng(fields[f]),
                    }
                  : null;
            if (site !== null) {
              this.table.widgetSites.push({ owner: name, site });
            }
          }
        }
      }
    }
  }

  /** Экраны (5.0): ресурсы – граф `{name,host}` или айтем `{key,host}`. */
  private screenList(nodes: ValueNode[], path: EditPath, owner: string): void {
    this.table.listLengths.set(JSON.stringify(path), nodes.length);
    for (let s = 0; s < nodes.length; s++) {
      const screen = asMap(nodes[s]);
      if (screen === null) {
        continue;
      }
      const items = this.listOf(screen, 'screen_items', [...path, s]);
      for (let i = 0; i < items.length; i++) {
        const item = asMap(items[i]);
        if (item === null) {
          continue;
        }
        const resource = asMap(fieldNode(item, 'resource'));
        if (resource === null) {
          continue;
        }
        const resourcetype = fieldStr(item, 'resourcetype');
        const base = [...path, s, 'screen_items', i];
        const site: RefSite | null =
          resourcetype === '0' || resourcetype === '20'
            ? {
                isGraph: true,
                host: fieldStr(resource, 'host'),
                key: '',
                name: fieldStr(resource, 'name'),
                editPath: base,
                range: rng(items[i]),
              }
            : resourcetype === '1' ||
                resourcetype === '19' ||
                resourcetype === '3' ||
                resourcetype === '7'
              ? {
                  isGraph: false,
                  host: fieldStr(resource, 'host'),
                  key: fieldStr(resource, 'key'),
                  name: '',
                  editPath: base,
                  range: rng(items[i]),
                }
              : null;
        if (site !== null) {
          this.table.screenSites.push({ owner, site });
        }
      }
    }
  }

  private valuemapList(nodes: ValueNode[], path: EditPath, host: string): void {
    this.table.listLengths.set(JSON.stringify(path), nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!isMap(node)) {
        continue;
      }
      const name = fieldStr(node, 'name');
      const obj: DelObj = {
        id: objectId('valuemap', host, node),
        kind: 'valuemap',
        name,
        host,
        names: [],
        editPath: [...path, i],
        range: rng(node),
      };
      this.add(obj);
    }
  }

  private container(map: ValueMapNode, path: EditPath, isTemplate: boolean): void {
    const kind: ObjKind = isTemplate ? 'template' : 'host';
    const idKind = isTemplate ? 'template' : 'host';
    const tech = fieldStr(map, isTemplate ? 'template' : 'host');
    const id = objectId(idKind, '', map);
    const names: string[] = [];
    for (const key of ['name', 'template']) {
      const value = fieldStr(map, key);
      if (value !== '' && !names.includes(value)) {
        names.push(value);
      }
    }
    const obj: DelObj = {
      id,
      kind,
      name: objectName(map),
      host: tech,
      names,
      editPath: path,
      range: rng(map),
    };
    const containerItems: DelObj[] = [];
    this.table.containerItems.set(id, containerItems);
    this.add(obj);

    this.pushLinked(map, 'templates', path, obj.name);

    const items = this.listOf(map, 'items', path);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!isMap(item)) {
        continue;
      }
      const before = this.table.objects.length;
      this.addItem(item, [...path, 'items', i], id, tech);
      containerItems.push(
        ...this.table.objects.slice(before).filter((o) => ITEM_KINDS.has(o.kind)),
      );
    }

    this.triggerList(
      fieldList(map, 'triggers'),
      [...path, 'triggers'],
      id,
      tech,
      false,
      fieldStr(map, 'key'),
    );

    const llds = this.listOf(map, 'discovery_rules', path);
    for (let i = 0; i < llds.length; i++) {
      const rule = llds[i];
      if (!isMap(rule)) {
        continue;
      }
      const before = this.table.objects.length;
      this.lld(rule, [...path, 'discovery_rules', i], id, tech);
      containerItems.push(
        ...this.table.objects.slice(before).filter((o) => ITEM_KINDS.has(o.kind)),
      );
    }

    // value maps: 5.0/5.2 – глобальные (на уровне экспорта), 6.0+ – у контейнера
    if (this.version === '5.0' || this.version === '5.2') {
      // nothing: глобальный список разбирается на уровне экспорта
    } else {
      this.valuemapList(fieldList(map, 'valuemaps'), [...path, 'valuemaps'], tech);
    }

    this.dashboardList(fieldList(map, 'dashboards'), [...path, 'dashboards']);

    if (isTemplate && this.version === '5.0') {
      this.screenList(fieldList(map, 'screens'), [...path, 'screens'], obj.name);
    }
  }

  walk(exp: ValueMapNode): Table {
    const base: EditPath = ['zabbix_export'];

    const templates = this.listOf(exp, 'templates', base);
    for (let i = 0; i < templates.length; i++) {
      const tpl = templates[i];
      if (isMap(tpl)) {
        this.container(tpl, [...base, 'templates', i], true);
      }
    }
    const hosts = this.listOf(exp, 'hosts', base);
    for (let i = 0; i < hosts.length; i++) {
      const hostNode = hosts[i];
      if (isMap(hostNode)) {
        this.container(hostNode, [...base, 'hosts', i], false);
      }
    }

    // корневые триггеры/графи/дашборды/value maps уровня экспорта
    this.triggerList(this.listOf(exp, 'triggers', base), [...base, 'triggers'], '', '', false);
    this.table.rootTriggers = this.table.objects.filter(
      (o) =>
        o.kind === 'trigger' && o.editPath[0] === 'zabbix_export' && o.editPath[1] === 'triggers',
    );

    this.graphList(fieldList(exp, 'graphs'), [...base, 'graphs'], undefined, 'graph');
    this.dashboardList(fieldList(exp, 'dashboards'), [...base, 'dashboards']);
    if (this.version === '5.0' || this.version === '5.2') {
      this.valuemapList(fieldList(exp, 'value_maps'), [...base, 'value_maps'], '');
    }

    return this.table;
  }
}

/* --------------------------------------------------------------- каскад */

function entryFor(obj: DelObj): DeletePlanEntry {
  const kindMap: Record<ObjKind, DeleteObjectKind> = {
    template: 'template',
    host: 'host',
    item: 'item',
    item_prototype: 'item-prototype',
    lld: 'lld',
    trigger: 'trigger',
    trigger_prototype: 'trigger-prototype',
    host_prototype: 'host-prototype',
    graph: 'graph',
    graph_prototype: 'graph-prototype',
    dashboard: 'dashboard',
    valuemap: 'valuemap',
  };
  return {
    kind: kindMap[obj.kind],
    name: obj.name,
    editPath: obj.editPath,
    range: obj.range,
  };
}

/** Операции `remove`; когда все элементы списка удалены – снимается ключ списка. */
function buildOps(
  deletions: DeletePlanEntry[],
  mods: DeletePlanModification[],
  listLengths: Map<string, number>,
): EditOp[] {
  const ops: EditOp[] = [];
  const groups = new Map<string, { listPath: EditPath; indices: Set<number>; ops: EditOp[] }>();
  const push = (path: EditPath): void => {
    const last = path[path.length - 1];
    if (typeof last !== 'number') {
      ops.push({ kind: 'remove', path });
      return;
    }
    const listPath = path.slice(0, -1);
    const key = JSON.stringify(listPath);
    let group = groups.get(key);
    if (group === undefined) {
      group = { listPath, indices: new Set(), ops: [] };
      groups.set(key, group);
    }
    group.indices.add(last);
    group.ops.push({ kind: 'remove', path });
  };
  for (const d of deletions) {
    push(d.editPath);
  }
  for (const m of mods) {
    push(m.editPath);
  }
  for (const group of groups.values()) {
    const len = listLengths.get(JSON.stringify(group.listPath));
    if (len !== undefined && group.indices.size === len) {
      ops.push({ kind: 'remove', path: group.listPath });
    } else {
      ops.push(...group.ops);
    }
  }
  return outermost(ops);
}

/**
 * Каскад может удалять и узел, и что-то внутри него (или один узел дважды):
 * пересекающиеся правки не применяются, поэтому остаются только внешние.
 */
function outermost(ops: EditOp[]): EditOp[] {
  const paths = new Set(ops.map((op) => JSON.stringify(op.path)));
  const seen = new Set<string>();
  return ops.filter((op) => {
    const key = JSON.stringify(op.path);
    if (seen.has(key)) return false;
    seen.add(key);
    for (let n = 1; n < op.path.length; n++) {
      if (paths.has(JSON.stringify(op.path.slice(0, n)))) return false;
    }
    return true;
  });
}

/**
 * План удаления: каскад от цели по индексам обхода. Объект удаляется, если без
 * него невозможен; иначе снимается ссылка. Формулы только перечисляются.
 */
export function planDeletion(text: string, version: string, target: DeleteTarget): DeletePlan {
  const empty: DeletePlan = {
    deletions: [],
    modifications: [],
    formulas: [],
    notFound: true,
    ops: [],
  };
  const { document, errors } = parseDocument(text);
  if (errors.length > 0) {
    return empty;
  }
  const root = asMap(valueFromAst(document));
  if (root === null) {
    return empty;
  }
  const exp = asMap(fieldNode(root, 'zabbix_export'));
  if (exp === null) {
    return empty;
  }

  const table = new Walker(text, version).walk(exp);
  const targetObj = table.byId.get(target.nodeId);
  if (targetObj === undefined) {
    return empty;
  }

  const deleted = new Set<string>([targetObj.id]);
  const deletedItemRefs = new Set<string>();
  if (ITEM_KINDS.has(targetObj.kind) && targetObj.key !== undefined) {
    deletedItemRefs.add(itemKey(targetObj.host, targetObj.key));
  }
  const roots: EditPath[] = [targetObj.editPath];
  const deletions: DeletePlanEntry[] = [entryFor(targetObj)];
  const modifications: DeletePlanModification[] = [];
  const formulas: DeletePlanFormula[] = [];
  const modKeys = new Set<string>();
  const formulaIds = new Set<string>();
  const queue: DelObj[] = [targetObj];

  function isInside(path: EditPath): boolean {
    return roots.some((r) => r.length <= path.length && r.every((seg, i) => seg === path[i]));
  }

  function addDeleted(obj: DelObj): void {
    if (deleted.has(obj.id)) {
      return;
    }
    deleted.add(obj.id);
    if (ITEM_KINDS.has(obj.kind) && obj.key !== undefined) {
      deletedItemRefs.add(itemKey(obj.host, obj.key));
    }
    if (!isInside(obj.editPath)) {
      deletions.push(entryFor(obj));
      roots.push(obj.editPath);
    }
    queue.push(obj);
  }

  function addMod(
    kind: DeleteModificationKind,
    name: string,
    detail: string,
    editPath: EditPath,
    range: RefRange,
  ): void {
    if (isInside(editPath)) {
      return;
    }
    const key = JSON.stringify(editPath);
    if (modKeys.has(key)) {
      return;
    }
    modKeys.add(key);
    modifications.push({ kind, name, detail, editPath, range });
  }

  function addFormula(obj: DelObj): void {
    if (isInside(obj.editPath) || formulaIds.has(obj.id)) {
      return;
    }
    formulaIds.add(obj.id);
    formulas.push({
      name: obj.name,
      detail: obj.formulaText ?? '',
      editPath: obj.editPath,
      range: obj.range,
    });
  }

  function processGraphForItem(graph: DelObj, host: string, key: string): void {
    const gitems = graph.gitems ?? [];
    const matching = gitems.filter((s) => s.host === host && s.key === key);
    const yHit =
      (graph.ymin !== undefined && graph.ymin.host === host && graph.ymin.key === key) ||
      (graph.ymax !== undefined && graph.ymax.host === host && graph.ymax.key === key);
    if (matching.length === 0) {
      if (yHit && !deleted.has(graph.id)) {
        if (graph.ymin !== undefined && graph.ymin.host === host && graph.ymin.key === key) {
          addMod(
            'graph_yaxis',
            graph.name,
            'ymin_item_1 axis',
            graph.ymin.editPath,
            graph.ymin.range,
          );
        }
        if (graph.ymax !== undefined && graph.ymax.host === host && graph.ymax.key === key) {
          addMod(
            'graph_yaxis',
            graph.name,
            'ymax_item_1 axis',
            graph.ymax.editPath,
            graph.ymax.range,
          );
        }
      }
      return;
    }
    if (deleted.has(graph.id)) {
      return;
    }
    const allDeleted = gitems.every((s) => deletedItemRefs.has(itemKey(s.host, s.key)));
    if (allDeleted && gitems.length > 0) {
      addDeleted(graph);
      return;
    }
    for (const s of matching) {
      addMod('graph_item', graph.name, `item ${s.host}/${s.key}`, s.editPath, s.range);
    }
  }

  function process(obj: DelObj): void {
    switch (obj.kind) {
      case 'item':
      case 'item_prototype':
      case 'lld': {
        if (obj.key === undefined) {
          return;
        }
        const ref = itemKey(obj.host, obj.key);
        for (const o of table.byMaster.get(ref) ?? []) {
          addDeleted(o);
        }
        for (const o of table.byParent.get(ref) ?? []) {
          addDeleted(o);
        }
        // Триггер внутри удаляемого узла исчезает вместе с ним, даже без ссылки на
        // ключ (≤5.2: `{last()}`), и зависимости на него тоже надо снять.
        const nested = (path: EditPath): boolean => obj.editPath.every((seg, i) => seg === path[i]);
        for (const t of table.triggers) {
          if (!deleted.has(t.id) && (t.itemRefs?.has(ref) === true || nested(t.editPath))) {
            addDeleted(t);
          }
        }
        for (const c of table.calculated) {
          if (c.formulaRefs !== undefined && c.formulaRefs.has(ref)) {
            addFormula(c);
          }
        }
        for (const g of table.graphs) {
          processGraphForItem(g, obj.host, obj.key);
        }
        for (const { owner, site } of table.widgetSites) {
          if (!site.isGraph && site.host === obj.host && site.key === obj.key) {
            addMod(
              'dashboard_field',
              owner,
              `widget field (${site.host}/${site.key})`,
              site.editPath,
              site.range,
            );
          }
        }
        for (const { owner, site } of table.screenSites) {
          if (!site.isGraph && site.host === obj.host && site.key === obj.key) {
            addMod(
              'screen_item',
              owner,
              `screen element (${site.host}/${site.key})`,
              site.editPath,
              site.range,
            );
          }
        }
        return;
      }
      case 'trigger':
      case 'trigger_prototype': {
        for (const t of table.triggers) {
          for (const dep of t.deps ?? []) {
            if (
              dep.name === obj.name &&
              dep.expression === (obj.expression ?? '') &&
              dep.recovery === (obj.recovery ?? '')
            ) {
              addMod(
                'trigger_dependency',
                t.name,
                `dependency on “${obj.name}”`,
                dep.editPath,
                dep.range,
              );
            }
          }
        }
        return;
      }
      case 'valuemap': {
        for (const o of table.itemsWithVm) {
          if (o.vmName === obj.name && (obj.host === '' || o.host === obj.host)) {
            addMod(
              'valuemap',
              o.name,
              'valuemap tag',
              [...o.editPath, 'valuemap'],
              o.vmRange ?? o.range,
            );
          }
        }
        return;
      }
      case 'graph':
      case 'graph_prototype': {
        for (const { owner, site } of table.widgetSites) {
          if (site.isGraph && site.name === obj.name && obj.hosts?.has(site.host) === true) {
            addMod(
              'dashboard_field',
              owner,
              `widget field (graph “${obj.name}”)`,
              site.editPath,
              site.range,
            );
          }
        }
        for (const { owner, site } of table.screenSites) {
          if (site.isGraph && site.name === obj.name && obj.hosts?.has(site.host) === true) {
            addMod(
              'screen_item',
              owner,
              `screen element (graph “${obj.name}”)`,
              site.editPath,
              site.range,
            );
          }
        }
        return;
      }
      case 'template':
      case 'host': {
        for (const site of table.linkedSites) {
          if (site.name === obj.host) {
            addMod(
              'linked_template',
              site.owner,
              `linked template “${site.name}”`,
              site.editPath,
              site.range,
            );
          }
        }
        for (const t of table.rootTriggers) {
          if (deleted.has(t.id)) {
            continue;
          }
          const text = t.expression ?? '';
          if (obj.names.some((n) => n !== '' && text.includes(`/${n}/`))) {
            addDeleted(t);
          }
        }
        for (const o of table.containerItems.get(obj.id) ?? []) {
          addDeleted(o);
        }
        return;
      }
      default:
        return;
    }
  }

  while (queue.length > 0) {
    process(queue.shift()!);
  }

  // объекты, удалённые после выдачи изменения, снимают и сами изменения
  const mods = modifications.filter((m) => !isInside(m.editPath));
  const forms = formulas.filter((f) => !isInside(f.editPath));

  deletions.sort((a, b) => a.range.start - b.range.start || a.range.end - b.range.end);
  mods.sort((a, b) => a.range.start - b.range.start || a.range.end - b.range.end);
  forms.sort((a, b) => a.range.start - b.range.start || a.range.end - b.range.end);

  return {
    deletions,
    modifications: mods,
    formulas: forms,
    notFound: false,
    ops: buildOps(deletions, mods, table.listLengths),
  };
}
