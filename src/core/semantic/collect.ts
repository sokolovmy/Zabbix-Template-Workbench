/**
 * Обход `ValueNode` – сбор объектов (цели разрешения), ссылок (виды из
 * карточки) и полей `uuid`. Порт `CConfigurationImport::gatherReferences`
 * и `process*` (коммит `zabbix.lock`) в сырых данных файла (имена констант,
 * поля как в файле: `graph_items`, а не `gitems`).
 *
 * Пути – как в движке V1: `/zabbix_export/templates/template(1)/items/item(2)`
 * (INDEXED_ARRAY – `prefix(N)`, 1-based; одиночные map-поля – `field/subfield`).
 */
import { fullExpression } from '../form/dependencies';
import { decodeWithMap } from './decode';
import type { Reference, RefObject, RefRange, ReferenceTarget } from '../../contracts/refs';
import type { ValueMapNode, ValueNode } from '../../contracts/diagnostics';
import { asMap, fieldList, fieldNode, fieldString, rangeOf } from './node';
import { extractExpressionRefs, type ExpressionRefOptions } from './expressions';
import type { UuidEntry } from './types';

function join(path: string, tag: string): string {
  return (path === '/' ? path : `${path}/`) + tag;
}

function listPath(parentPath: string, field: string, prefix: string, index: number): string {
  return `${join(parentPath, field)}/${prefix}(${index + 1})`;
}

function zeroRange(node: ValueNode | undefined): RefRange {
  return rangeOf(node) ?? { start: 0, end: 0 };
}

/** Типы полей виджетов дашборда – ссылки на айтемы/графы (имена в файле). */
const WIDGET_ITEM_FIELDS = new Set(['ITEM', 'ITEM_PROTOTYPE']);
const WIDGET_GRAPH_FIELDS = new Set(['GRAPH', 'GRAPH_PROTOTYPE']);

export interface CollectResult {
  objects: RefObject[];
  references: Reference[];
  uuids: UuidEntry[];
}

class Collector {
  objects: RefObject[] = [];
  references: Reference[] = [];
  uuids: UuidEntry[] = [];

  constructor(
    private version: string,
    private text: string,
  ) {}

  // ------------------------------------------------------------ вспомогательное

  /**
   * Ссылки на айтемы из поля-выражения/формулы. `core/lang` разбирается ИСХОДНЫЙ
   * контент по `valueRange` (для block-скаляров значение без отступов не
   * отображается линейно в документ), позиции сдвигаются от `valueRange`.
   */
  private addExpressionFieldRefs(
    map: ValueMapNode,
    field: string,
    path: string,
    opts: ExpressionRefOptions,
  ): void {
    const range = rangeOf(fieldNode(map, field));
    if (range === null) {
      return;
    }
    const raw = this.text.slice(range.start, range.end);
    const head = this.text.trimStart()[0];
    if (head !== '{' && head !== '<') {
      this.addExpressionRefs(raw, range, join(path, field), opts);
      return;
    }
    const { value: decoded, at } = decodeWithMap(raw, head === '<' ? 'xml' : 'json');
    const shift = (r: RefRange): RefRange => ({
      start: range.start + at[r.start]!,
      end: range.start + at[r.end]!,
    });
    for (const ref of extractExpressionRefs(decoded, { start: 0, end: decoded.length }, opts)) {
      const moved = Object.fromEntries(
        Object.entries(ref).map(([k, v]) => [
          k,
          v !== null && typeof v === 'object' && 'start' in v ? shift(v as RefRange) : v,
        ]),
      ) as typeof ref;
      if (moved.parts) {
        moved.parts = Object.fromEntries(
          Object.entries(moved.parts).map(([k, v]) => [
            k,
            v !== null && typeof v === 'object' && 'start' in v ? shift(v as RefRange) : v,
          ]),
        ) as typeof moved.parts;
      }
      this.references.push({ ...moved, path: join(path, field) });
    }
  }

  private addObject(
    type: RefObject['type'],
    name: string,
    range: RefRange,
    extra: Partial<RefObject> = {},
  ): void {
    this.objects.push({ type, name, range, ...extra });
  }

  private addUuid(map: ValueMapNode, path: string, namespace: string): void {
    const uuid = fieldString(map, 'uuid');
    const range = rangeOf(fieldNode(map, 'uuid'));
    if (uuid !== null && range !== null) {
      this.uuids.push({ uuid, range, path: join(path, 'uuid'), namespace });
    }
  }

  private addRef(
    kind: Reference['kind'],
    range: RefRange,
    path: string,
    target: ReferenceTarget,
    parts?: Reference['parts'],
    hostRange?: RefRange | null,
  ): void {
    this.references.push({
      kind,
      range,
      path,
      target,
      ...(parts ? { parts } : {}),
      ...(hostRange ? { hostRange } : {}),
    });
  }

  /** Ссылки на айтемы из выражения/формулы (path проставляется здесь). */
  private addExpressionRefs(
    value: string,
    valueRange: RefRange,
    path: string,
    opts: ExpressionRefOptions,
  ): void {
    for (const ref of extractExpressionRefs(value, valueRange, opts)) {
      this.references.push({ ...ref, path });
    }
  }

  // ------------------------------------------------------------ корень

  collect(document: ValueNode): CollectResult {
    const root = asMap(document);
    const exp = root !== null ? asMap(fieldNode(root, 'zabbix_export')) : null;
    if (exp === null) {
      return { objects: this.objects, references: this.references, uuids: this.uuids };
    }
    const base = '/zabbix_export';

    this.collectGroupList(exp, 'template_groups', 'template_group', base, 'template_group');
    this.collectGroupList(exp, 'host_groups', 'host_group', base, 'host_group');

    this.collectContainers(exp, 'templates', 'template', base, true);
    this.collectContainers(exp, 'hosts', 'host', base, false);

    this.collectGraphList(exp, 'graphs', base, undefined, 'graph');
    this.collectTriggerList(exp, base, undefined, false);
    this.collectDashboardList(exp, 'dashboards', base);

    return { objects: this.objects, references: this.references, uuids: this.uuids };
  }

  // ------------------------------------------------------------ группы (верхний уровень)

  private collectGroupList(
    exp: ValueMapNode,
    field: string,
    prefix: string,
    basePath: string,
    namespace: string,
  ): void {
    const list = fieldList(exp, field);
    for (let i = 0; i < list.length; i++) {
      const map = asMap(list[i]);
      if (map === null) {
        continue;
      }
      const path = listPath(basePath, field, prefix, i);
      const name = fieldString(map, 'name');
      if (name !== null) {
        this.addObject(namespace as RefObject['type'], name, zeroRange(list[i]), {
          uuid: fieldString(map, 'uuid') ?? undefined,
        });
      }
      this.addUuid(map, path, namespace);
    }
  }

  // ------------------------------------------------------------ шаблоны/хосты

  private collectContainers(
    exp: ValueMapNode,
    field: string,
    prefix: string,
    basePath: string,
    isTemplate: boolean,
  ): void {
    const list = fieldList(exp, field);
    for (let i = 0; i < list.length; i++) {
      const map = asMap(list[i]);
      if (map === null) {
        continue;
      }
      const path = listPath(basePath, field, prefix, i);
      const name = fieldString(map, isTemplate ? 'template' : 'host');
      const namespace = isTemplate ? 'template' : 'host';
      if (name !== null) {
        this.addObject(namespace as RefObject['type'], name, zeroRange(list[i]), {
          uuid: fieldString(map, 'uuid') ?? undefined,
        });
      }
      this.addUuid(map, path, namespace);

      const ctx = { host: name ?? '' };

      // группы: у шаблона – template_groups, у хоста – host_groups (префикс 'group')
      this.collectGroupRefs(map, path, isTemplate);

      this.collectItemList(map, path, ctx);
      this.collectDiscoveryRuleList(map, path, ctx);
      this.collectValuemapList(map, path, ctx);
      this.collectDashboardList(map, 'dashboards', path);
      if (isTemplate) {
        this.collectScreens(map, path);
      }
    }
  }

  private collectGroupRefs(
    container: ValueMapNode,
    containerPath: string,
    isTemplate: boolean,
  ): void {
    const kind: ReferenceTarget['kind'] = isTemplate ? 'template_group' : 'host_group';
    const list = fieldList(container, 'groups');
    for (let i = 0; i < list.length; i++) {
      const item = asMap(list[i]);
      if (item === null) {
        continue;
      }
      const name = fieldString(item, 'name');
      const range = rangeOf(fieldNode(item, 'name'));
      if (name !== null && range !== null) {
        this.addRef(kind, range, join(listPath(containerPath, 'groups', 'group', i), 'name'), {
          kind,
          name,
        });
      }
    }
  }

  // ------------------------------------------------------------ айтемы

  private collectItemList(map: ValueMapNode, path: string, ctx: { host: string }): void {
    const list = fieldList(map, 'items');
    for (let i = 0; i < list.length; i++) {
      const item = asMap(list[i]);
      if (item === null) {
        continue;
      }
      this.collectItem(item, listPath(path, 'items', 'item', i), ctx, 'item');
    }
  }

  /** Айтем или прототип айтема (общая структура ссылок). */
  private collectItem(
    map: ValueMapNode,
    path: string,
    ctx: { host: string },
    objectType: 'item' | 'item_prototype',
  ): void {
    const key = fieldString(map, 'key');
    if (key !== null) {
      this.addObject(objectType, key, zeroRange(map), { host: ctx.host, key });
    }
    this.addUuid(map, path, 'item');

    if (fieldString(map, 'type') === 'DEPENDENT') {
      this.collectMasterItem(map, path, ctx.host);
    }
    this.collectValuemapRef(map, path, ctx.host);

    // формула вычисляемого айтема
    if (fieldString(map, 'type') === 'CALCULATED') {
      this.addExpressionFieldRefs(map, 'params', path, {
        host: ctx.host,
        lldmacros: objectType === 'item_prototype',
        calculated: true,
        version: this.version,
      });
    }

    // триггеры: у айтема – `triggers`, у прототипа айтема – `trigger_prototypes`
    this.collectTriggerList(
      map,
      path,
      ctx,
      objectType === 'item_prototype',
      fieldString(map, 'key'),
    );
  }

  /** `master_item.key` – одиночный map (не список). */
  private collectMasterItem(map: ValueMapNode, path: string, host: string): void {
    const master = asMap(fieldNode(map, 'master_item'));
    if (master === null) {
      return;
    }
    const key = fieldString(master, 'key');
    const range = rangeOf(fieldNode(master, 'key'));
    if (key !== null && range !== null) {
      this.addRef('master_item', range, join(join(path, 'master_item'), 'key'), {
        kind: 'item',
        host,
        key,
      });
    }
  }

  /** `valuemap.name` – одиночный map. */
  private collectValuemapRef(map: ValueMapNode, path: string, host: string): void {
    const valuemap = asMap(fieldNode(map, 'valuemap'));
    if (valuemap === null) {
      return;
    }
    const name = fieldString(valuemap, 'name');
    const range = rangeOf(fieldNode(valuemap, 'name'));
    if (name !== null && range !== null) {
      this.addRef('valuemap', range, join(join(path, 'valuemap'), 'name'), {
        kind: 'valuemap',
        host,
        name,
      });
    }
  }

  private collectValuemapList(map: ValueMapNode, path: string, ctx: { host: string }): void {
    const list = fieldList(map, 'valuemaps');
    for (let i = 0; i < list.length; i++) {
      const vm = asMap(list[i]);
      if (vm === null) {
        continue;
      }
      const vmPath = listPath(path, 'valuemaps', 'valuemap', i);
      const name = fieldString(vm, 'name');
      if (name !== null) {
        this.addObject('valuemap', name, zeroRange(list[i]), { host: ctx.host });
      }
      this.addUuid(vm, vmPath, 'valuemap');
    }
  }

  // ------------------------------------------------------------ триггеры

  private collectTriggerList(
    map: ValueMapNode,
    path: string,
    ctx: { host: string } | undefined,
    isPrototype: boolean,
    /** Ключ элемента, внутри которого лежат триггеры. */
    itemKey: string | null = null,
  ): void {
    const field = isPrototype ? 'trigger_prototypes' : 'triggers';
    const prefix = isPrototype ? 'trigger_prototype' : 'trigger';
    const list = fieldList(map, field);
    for (let i = 0; i < list.length; i++) {
      const trigger = asMap(list[i]);
      if (trigger === null) {
        continue;
      }
      this.collectTrigger(trigger, listPath(path, field, prefix, i), ctx, isPrototype, itemKey);
    }
  }

  private collectTrigger(
    map: ValueMapNode,
    path: string,
    ctx: { host: string } | undefined,
    isPrototype: boolean,
    itemKey: string | null,
  ): void {
    // в файле имя триггера – поле `name` (нормализация Zabbix отображает его
    // в `description`, по которому зависимости и ищет Referencer)
    const description = fieldString(map, 'name') ?? fieldString(map, 'description') ?? '';
    const expression = fieldString(map, 'expression');
    const recovery = fieldString(map, 'recovery_expression') ?? '';
    const type: RefObject['type'] = isPrototype ? 'trigger_prototype' : 'trigger';

    const full = (value: string): string =>
      itemKey === null ? value : fullExpression(value, ctx?.host ?? '', itemKey);
    this.addObject(type, description, zeroRange(map), {
      host: ctx?.host,
      // Зависимости ссылаются на полную запись, а внутри элемента (≤5.2) она короткая.
      expression: expression === null ? undefined : full(expression),
      recovery_expression: full(recovery),
    });
    this.addUuid(map, path, 'trigger');

    // выражение и восстановление – ссылки на айтемы
    const host = ctx?.host ?? '';
    const lldmacros = isPrototype;
    this.addExpressionFieldRefs(map, 'expression', path, {
      host,
      lldmacros,
      version: this.version,
    });
    this.addExpressionFieldRefs(map, 'recovery_expression', path, {
      host,
      lldmacros,
      version: this.version,
    });

    // зависимости триггеров
    const deps = fieldList(map, 'dependencies');
    for (let i = 0; i < deps.length; i++) {
      const dep = asMap(deps[i]);
      if (dep === null) {
        continue;
      }
      const depName = fieldString(dep, 'name');
      const depExpr = fieldString(dep, 'expression');
      const depRecovery = fieldString(dep, 'recovery_expression') ?? '';
      const nameRange = rangeOf(fieldNode(dep, 'name'));
      const depPath = listPath(path, 'dependencies', 'dependency', i);
      if (depName !== null && depExpr !== null && nameRange !== null) {
        this.addRef('trigger_dependency', nameRange, join(depPath, 'name'), {
          kind: 'trigger',
          name: depName,
          expression: depExpr,
          recovery_expression: depRecovery,
        });
      }
      // Копии expression/recovery_expression – ссылки на айтемы из них: при
      // переименовании копии остаются синхронными с выражением триггера.
      // gatherReferences эти выражения не разбирает (зависимость сопоставляется
      // по name+expression+recovery) – расширение индекса для редактора.
      this.addExpressionFieldRefs(dep, 'expression', depPath, {
        host,
        lldmacros,
        version: this.version,
      });
      this.addExpressionFieldRefs(dep, 'recovery_expression', depPath, {
        host,
        lldmacros,
        version: this.version,
      });
    }
  }

  // ------------------------------------------------------------ правила LLD

  private collectDiscoveryRuleList(map: ValueMapNode, path: string, ctx: { host: string }): void {
    const list = fieldList(map, 'discovery_rules');
    for (let i = 0; i < list.length; i++) {
      const rule = asMap(list[i]);
      if (rule === null) {
        continue;
      }
      this.collectDiscoveryRule(rule, listPath(path, 'discovery_rules', 'discovery_rule', i), ctx);
    }
  }

  private collectDiscoveryRule(map: ValueMapNode, path: string, ctx: { host: string }): void {
    const key = fieldString(map, 'key');
    if (key !== null) {
      this.addObject('discovery_rule', key, zeroRange(map), { host: ctx.host, key });
    }
    this.addUuid(map, path, 'item');

    if (fieldString(map, 'type') === 'DEPENDENT') {
      this.collectMasterItem(map, path, ctx.host);
    }

    // родительский LLD (прототипы правил) – одиночный map
    const parent = asMap(fieldNode(map, 'parent_discovery_rule'));
    if (parent !== null) {
      const parentKey = fieldString(parent, 'key');
      const parentKeyRange = rangeOf(fieldNode(parent, 'key'));
      if (parentKey !== null && parentKeyRange !== null) {
        this.addRef(
          'parent_discovery_rule',
          parentKeyRange,
          join(join(path, 'parent_discovery_rule'), 'key'),
          { kind: 'discovery_rule', host: ctx.host, key: parentKey },
        );
      }
    }

    // прототипы айтемов
    const protos = fieldList(map, 'item_prototypes');
    for (let i = 0; i < protos.length; i++) {
      const proto = asMap(protos[i]);
      if (proto === null) {
        continue;
      }
      this.collectItem(
        proto,
        listPath(path, 'item_prototypes', 'item_prototype', i),
        ctx,
        'item_prototype',
      );
    }

    this.collectTriggerList(map, path, ctx, true);
    this.collectGraphList(map, 'graph_prototypes', path, ctx.host, 'graph_prototype');
    this.collectHostPrototypeList(map, path, ctx);
  }

  // ------------------------------------------------------------ графи

  private collectGraphList(
    map: ValueMapNode,
    field: string,
    basePath: string,
    fixedHost: string | undefined,
    objectType: 'graph' | 'graph_prototype',
  ): void {
    const prefix = objectType === 'graph' ? 'graph' : 'graph_prototype';
    const list = fieldList(map, field);
    for (let i = 0; i < list.length; i++) {
      const graph = asMap(list[i]);
      if (graph === null) {
        continue;
      }
      this.collectGraph(graph, listPath(basePath, field, prefix, i), fixedHost, objectType);
    }
  }

  private collectGraph(
    map: ValueMapNode,
    path: string,
    fixedHost: string | undefined,
    objectType: 'graph' | 'graph_prototype',
  ): void {
    const name = fieldString(map, 'name');
    this.addUuid(map, path, 'graph');

    const hosts = new Set<string>();
    const collectItemRef = (itemNode: ValueNode | undefined, fieldPath: string): void => {
      const item = asMap(itemNode);
      if (item === null) {
        return;
      }
      const host = fieldString(item, 'host');
      const key = fieldString(item, 'key');
      const keyRange = rangeOf(fieldNode(item, 'key'));
      if (host !== null && key !== null && keyRange !== null) {
        hosts.add(host);
        this.addRef(
          'graph_item',
          keyRange,
          join(fieldPath, 'key'),
          { kind: 'item', host, key },
          undefined,
          rangeOf(fieldNode(item, 'host')),
        );
      }
    };

    // ymin/ymax_item_1 – одиночные map
    collectItemRef(fieldNode(map, 'ymin_item_1'), join(path, 'ymin_item_1'));
    collectItemRef(fieldNode(map, 'ymax_item_1'), join(path, 'ymax_item_1'));

    // graph_items[].item
    const gitems = fieldList(map, 'graph_items');
    for (let i = 0; i < gitems.length; i++) {
      const gitem = asMap(gitems[i]);
      if (gitem === null) {
        continue;
      }
      collectItemRef(
        fieldNode(gitem, 'item'),
        `${listPath(path, 'graph_items', 'graph_item', i)}/item`,
      );
    }

    // объект графа: хост зафиксирован (прототип) или берётся из элементов
    if (name !== null) {
      if (fixedHost !== undefined) {
        this.addObject(objectType, name, zeroRange(map), { host: fixedHost });
      } else {
        for (const host of hosts) {
          this.addObject(objectType, name, zeroRange(map), { host });
        }
      }
    }
  }

  // ------------------------------------------------------------ хост-прототипы

  private collectHostPrototypeList(map: ValueMapNode, path: string, ctx: { host: string }): void {
    const list = fieldList(map, 'host_prototypes');
    for (let i = 0; i < list.length; i++) {
      const proto = asMap(list[i]);
      if (proto === null) {
        continue;
      }
      const protoPath = listPath(path, 'host_prototypes', 'host_prototype', i);
      this.addUuid(proto, protoPath, 'host_prototype');

      // group_links[].group.name – ссылки на группы хостов
      const links = fieldList(proto, 'group_links');
      for (let j = 0; j < links.length; j++) {
        const link = asMap(links[j]);
        if (link === null) {
          continue;
        }
        const group = asMap(fieldNode(link, 'group'));
        if (group === null) {
          continue;
        }
        const name = fieldString(group, 'name');
        const range = rangeOf(fieldNode(group, 'name'));
        if (name !== null && range !== null) {
          this.addRef(
            'host_group',
            range,
            `${listPath(protoPath, 'group_links', 'group_link', j)}/group/name`,
            { kind: 'host_group', name },
          );
        }
      }
    }
  }

  // ------------------------------------------------------------ дашборды

  private collectDashboardList(map: ValueMapNode, field: string, basePath: string): void {
    const list = fieldList(map, field);
    for (let i = 0; i < list.length; i++) {
      const dashboard = asMap(list[i]);
      if (dashboard === null) {
        continue;
      }
      this.collectDashboard(dashboard, listPath(basePath, field, 'dashboard', i));
    }
  }

  private collectDashboard(map: ValueMapNode, path: string): void {
    const name = fieldString(map, 'name');
    if (name !== null) {
      this.addObject('dashboard', name, zeroRange(map));
    }
    this.addUuid(map, path, 'dashboard');

    const pages = fieldList(map, 'pages');
    for (let p = 0; p < pages.length; p++) {
      const page = asMap(pages[p]);
      if (page === null) {
        continue;
      }
      const pagePath = listPath(path, 'pages', 'page', p);
      const widgets = fieldList(page, 'widgets');
      for (let w = 0; w < widgets.length; w++) {
        const widget = asMap(widgets[w]);
        if (widget === null) {
          continue;
        }
        this.collectWidgetFields(widget, listPath(pagePath, 'widgets', 'widget', w));
      }
    }
  }

  private collectWidgetFields(widget: ValueMapNode, path: string): void {
    const fields = fieldList(widget, 'fields');
    for (let f = 0; f < fields.length; f++) {
      const field = asMap(fields[f]);
      if (field === null) {
        continue;
      }
      const fieldType = fieldString(field, 'type');
      const value = asMap(fieldNode(field, 'value'));
      if (fieldType === null || value === null) {
        continue;
      }
      const fieldPath = listPath(path, 'fields', 'field', f);

      if (WIDGET_ITEM_FIELDS.has(fieldType)) {
        const host = fieldString(value, 'host');
        const key = fieldString(value, 'key');
        const keyRange = rangeOf(fieldNode(value, 'key'));
        if (host !== null && key !== null && keyRange !== null) {
          this.addRef(
            'dashboard_item',
            keyRange,
            join(fieldPath, 'value/key'),
            {
              kind: 'item',
              host,
              key,
            },
            undefined,
            rangeOf(fieldNode(value, 'host')),
          );
        }
      } else if (WIDGET_GRAPH_FIELDS.has(fieldType)) {
        const host = fieldString(value, 'host');
        const name = fieldString(value, 'name');
        const nameRange = rangeOf(fieldNode(value, 'name'));
        if (host !== null && name !== null && nameRange !== null) {
          this.addRef(
            'dashboard_graph',
            nameRange,
            join(fieldPath, 'value/name'),
            {
              kind: 'graph',
              host,
              name,
            },
            undefined,
            rangeOf(fieldNode(value, 'host')),
          );
        }
      } else if (fieldType === 'GROUP') {
        const name = fieldString(value, 'name');
        const nameRange = rangeOf(fieldNode(value, 'name'));
        if (name !== null && nameRange !== null) {
          this.addRef('dashboard_group', nameRange, join(fieldPath, 'value/name'), {
            kind: 'host_group',
            name,
          });
        }
      } else if (fieldType === 'HOST') {
        const host = fieldString(value, 'host');
        const hostRange = rangeOf(fieldNode(value, 'host'));
        if (host !== null && hostRange !== null) {
          this.addRef('dashboard_host', hostRange, join(fieldPath, 'value/host'), {
            kind: 'host',
            name: host,
          });
        }
      }
    }
  }

  // ------------------------------------------------------------ экраны (5.0)

  /** Экраны только у шаблонов 5.0; ресурс – граф `{name,host}` или айтем `{key,host}`. */
  private collectScreens(map: ValueMapNode, path: string): void {
    const screens = fieldList(map, 'screens');
    for (let i = 0; i < screens.length; i++) {
      const screen = asMap(screens[i]);
      if (screen === null) {
        continue;
      }
      const screenPath = listPath(path, 'screens', 'screen', i);
      const items = fieldList(screen, 'screen_items');
      for (let j = 0; j < items.length; j++) {
        const item = asMap(items[j]);
        if (item === null) {
          continue;
        }
        const resource = asMap(fieldNode(item, 'resource'));
        if (resource === null) {
          continue;
        }
        const resourceType = fieldString(item, 'resourcetype');
        const resourcePath = `${listPath(screenPath, 'screen_items', 'screen_item', j)}/resource`;
        // 0/20 – граф; 1/19/3/7 – айтем (host:key)
        if (resourceType === '0' || resourceType === '20') {
          const host = fieldString(resource, 'host');
          const name = fieldString(resource, 'name');
          const nameRange = rangeOf(fieldNode(resource, 'name'));
          if (host !== null && name !== null && nameRange !== null) {
            this.addRef(
              'screen_item',
              nameRange,
              `${resourcePath}/name`,
              {
                kind: 'graph',
                host,
                name,
              },
              undefined,
              rangeOf(fieldNode(resource, 'host')),
            );
          }
        } else if (
          resourceType === '1' ||
          resourceType === '19' ||
          resourceType === '3' ||
          resourceType === '7'
        ) {
          const host = fieldString(resource, 'host');
          const key = fieldString(resource, 'key');
          const keyRange = rangeOf(fieldNode(resource, 'key'));
          if (host !== null && key !== null && keyRange !== null) {
            this.addRef(
              'screen_item',
              keyRange,
              `${resourcePath}/key`,
              {
                kind: 'item',
                host,
                key,
              },
              undefined,
              rangeOf(fieldNode(resource, 'host')),
            );
          }
        }
      }
    }
  }
}

export function collect(document: ValueNode, version: string, text: string): CollectResult {
  return new Collector(version, text).collect(document);
}
