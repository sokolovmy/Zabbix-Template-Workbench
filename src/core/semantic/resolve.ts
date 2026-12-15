/**
 * S2: разрешение ссылок в пределах файла – порт `CImportReferencer::find*`
 * (коммит `zabbix.lock`). Неразрешённая ссылка – предупреждение
 * `reference-unresolved` (в Zabbix импорта – ошибка «Cannot find …»; в
 * редакторе ссылка может указывать на объект из другого файла/БД, поэтому
 * предупреждение). Текст – в стиле Zabbix с доступным контекстом.
 */
import type { Diagnostic } from '../../../docs/contracts/diagnostics';
import type { Reference, ReferenceTarget, RefObject } from '../../../docs/contracts/refs';

function itemKey(host: string, key: string): string {
  return `${host}\u0000${key}`;
}

function triggerKey(name: string, expression: string, recovery: string): string {
  return `${name}\u0000${expression}\u0000${recovery}`;
}

/** Индекс объектов файла для быстрого разрешения. */
class ObjectIndex {
  private items = new Set<string>();
  private discoveryRules = new Set<string>();
  private valuemaps = new Set<string>();
  private templateGroups = new Set<string>();
  private hostGroups = new Set<string>();
  private triggers = new Set<string>();
  private graphs = new Set<string>();
  private hosts = new Set<string>();

  constructor(objects: RefObject[]) {
    for (const obj of objects) {
      switch (obj.type) {
        case 'item':
        case 'item_prototype':
        case 'discovery_rule':
          if (obj.host !== undefined && obj.key !== undefined) {
            this.items.add(itemKey(obj.host, obj.key));
          }
          if (obj.type === 'discovery_rule' && obj.host !== undefined && obj.key !== undefined) {
            this.discoveryRules.add(itemKey(obj.host, obj.key));
          }
          break;
        case 'valuemap':
          if (obj.host !== undefined) {
            this.valuemaps.add(itemKey(obj.host, obj.name));
          }
          break;
        case 'template_group':
          this.templateGroups.add(obj.name);
          break;
        case 'host_group':
          this.hostGroups.add(obj.name);
          break;
        case 'trigger':
        case 'trigger_prototype':
          this.triggers.add(
            triggerKey(obj.name, obj.expression ?? '', obj.recovery_expression ?? ''),
          );
          break;
        case 'graph':
        case 'graph_prototype':
          if (obj.host !== undefined) {
            this.graphs.add(itemKey(obj.host, obj.name));
          }
          break;
        case 'host':
          this.hosts.add(obj.name);
          break;
        default:
          break;
      }
    }
  }

  resolve(target: ReferenceTarget): boolean {
    switch (target.kind) {
      case 'item':
        return this.items.has(itemKey(target.host, target.key));
      case 'valuemap':
        return this.valuemaps.has(itemKey(target.host, target.name));
      case 'template_group':
        return this.templateGroups.has(target.name);
      case 'host_group':
        return this.hostGroups.has(target.name);
      case 'discovery_rule':
        return this.discoveryRules.has(itemKey(target.host, target.key));
      case 'trigger':
        return this.triggers.has(
          triggerKey(target.name, target.expression, target.recovery_expression),
        );
      case 'graph':
        return this.graphs.has(itemKey(target.host, target.name));
      case 'host':
        return this.hosts.has(target.name);
    }
  }
}

/** Текст предупреждения в стиле Zabbix (контекст – доступные поля ссылки). */
function warningMessage(ref: Reference): string {
  const t = ref.target;
  switch (ref.kind) {
    case 'master_item':
      return t.kind === 'item'
        ? `Incorrect value for field "master_itemid": value "${t.key}" not found.`
        : 'Incorrect value for field "master_itemid".';
    case 'valuemap':
      return t.kind === 'valuemap' ? `Cannot find value map "${t.name}" on "${t.host}".` : '';
    case 'template_group':
    case 'host_group':
    case 'dashboard_group':
      return t.kind === 'template_group' || t.kind === 'host_group'
        ? `Group "${t.name}" does not exist.`
        : '';
    case 'parent_discovery_rule':
      return t.kind === 'discovery_rule'
        ? `Cannot find "parent_discovery_rule" with key "${t.key}" on "${t.host}".`
        : '';
    case 'trigger_dependency':
      return t.kind === 'trigger' ? `Trigger "${t.name}" does not exist.` : '';
    case 'dashboard_host':
      return t.kind === 'host' ? `Host "${t.name}" does not exist.` : '';
    case 'dashboard_graph':
      return t.kind === 'graph' ? `Cannot find graph "${t.name}" on "${t.host}".` : '';
    default:
      // expression_item / formula_item / graph_item / dashboard_item / screen_item
      if (t.kind === 'item') {
        return `Cannot find item "${t.key}" on "${t.host}".`;
      }
      if (t.kind === 'graph') {
        return `Cannot find graph "${t.name}" on "${t.host}".`;
      }
      return 'Reference not found.';
  }
}

/** Разрешить все ссылки; неразрешённые – предупреждения. */
export function resolveReferences(references: Reference[], objects: RefObject[]): Diagnostic[] {
  const index = new ObjectIndex(objects);
  const diagnostics: Diagnostic[] = [];

  for (const ref of references) {
    if (index.resolve(ref.target)) {
      continue;
    }
    diagnostics.push({
      code: 'reference-unresolved',
      severity: 'warning',
      message: warningMessage(ref),
      path: ref.path,
      tag: null,
      range: ref.range,
    });
  }

  return diagnostics;
}
