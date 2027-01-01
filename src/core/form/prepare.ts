/** Раскладка под конкретный объект: значения по умолчанию Zabbix и опции списков. */
import { templateHosts } from '../complete/hosts';
import { scopedMacros } from '../complete/scope';
import { userMacros } from '../complete/suggest';
import type { FormLayout, FormOption, FormRow, FormValue, TableColumn } from '../../contracts/view';
import { locateObjects, valueAtPath } from './locate';
import { resolveOptions } from './options';

const DEFAULTS: Record<string, string> = {
  'delay': '1m',
  'trends': '365d',
  'timeout': '',
  'status_codes': '200',
  'follow_redirects': 'YES',
  'post_type': 'RAW',
  'retrieve_mode': 'BODY',
  'request_method': 'GET',
  'output_format': 'RAW',
  'allow_traps': 'NO',
  'verify_peer': 'NO',
  'verify_host': 'NO',
  'inventory_link': 'NONE',
  'value_type': 'UNSIGNED',
  'status': 'ENABLED',
  'discover': 'DISCOVER',
  'priority': 'NOT_CLASSIFIED',
  'manual_close': 'NO',
  'recovery_mode': 'EXPRESSION',
  'correlation_mode': 'DISABLED',
  'query.filter.evaltype': 'AND_OR',
  'filter.evaltype': 'AND_OR',
};

function defaultFor(row: FormRow, kind: string, version: string | null): string | undefined {
  const path = row.path ?? '';
  const major = parseFloat(version ?? '8.2');
  if (path === 'history') return major < 5.4 ? '90d' : '31d';
  if (path === 'lifetime') return major < 7 ? '30d' : '7d';
  if (path === 'authtype')
    return row.options?.some((o) => o.value === 'NONE') ? 'NONE' : 'PASSWORD';
  if (path === 'type') return kind.startsWith('trigger') ? 'SINGLE' : row.defaultValue;
  return row.defaultValue ?? DEFAULTS[path];
}

/** Опции объектов берутся из шаблона, которому принадлежит редактируемый объект. */
function objectOptions(text: string, nodeId: string, kind: string): FormOption[] | null {
  const objects = locateObjects(text);
  const self = objects.find((o) => o.nodeId === nodeId);
  const template = objects.find(
    (o) =>
      o.kind === 'template' &&
      self !== undefined &&
      o.editPath.every((s, i) => self.editPath[i] === s),
  );
  if (self === undefined || template === undefined) return null;
  const inTemplate = (path: unknown[]): boolean => template.editPath.every((s, i) => path[i] === s);
  const out: FormOption[] = [];
  if (kind === 'valuemaps') {
    const maps = valueAtPath(template.value, 'valuemaps');
    for (const map of Array.isArray(maps) ? maps : []) {
      const name = valueAtPath(map, 'name');
      if (typeof name === 'string') out.push({ value: name, label: name });
    }
    return out.length > 0 ? out : null;
  }
  // Прототипы доступны как master только внутри того же правила LLD.
  const rulePath = self.editPath.slice(0, -2);
  for (const o of objects) {
    const sibling =
      o.kind === 'item-prototype' &&
      self.kind === 'item-prototype' &&
      rulePath.every((s, i) => o.editPath[i] === s);
    if ((o.kind !== 'item' && !sibling) || o.nodeId === nodeId || !inTemplate(o.editPath)) continue;
    const key = valueAtPath(o.value, 'key');
    const name = valueAtPath(o.value, 'name');
    if (typeof key === 'string') {
      out.push({ value: key, label: typeof name === 'string' ? `${name} (${key})` : key });
    }
  }
  return out;
}

export function prepareLayout(
  layout: FormLayout,
  text: string,
  nodeId: string,
  version: string | null,
): FormLayout {
  // Варианты и колонки, которых нет в версии файла, убираются из раскладки.
  const major = (v: string): number[] => v.split('.').map(Number);
  const supported = (o: { since?: string }): boolean => {
    if (o.since === undefined || version === null) return true;
    const [a = 0, b = 0] = major(version);
    const [c = 0, d = 0] = major(o.since);
    return a > c || (a === c && b >= d);
  };
  const column = (c: TableColumn): TableColumn => {
    const next = { ...c };
    if (c.optionSource !== undefined) next.options = resolveOptions(text, c.optionSource);
    if (next.options !== undefined) next.options = next.options.filter(supported);
    if (c.columns !== undefined) next.columns = c.columns.filter(supported).map(column);
    return next;
  };
  const prepare = (row: FormRow): FormRow => {
    const next: FormRow = { ...row };
    const def = defaultFor(row, layout.kind, version);
    if (def !== undefined) next.defaultValue = def;
    const source = row.optionSource;
    if (source !== undefined) {
      const own =
        source.kind === 'items' || source.kind === 'valuemaps'
          ? objectOptions(text, nodeId, source.kind)
          : null;
      next.options = own ?? resolveOptions(text, source);
    }
    if (next.options !== undefined) next.options = next.options.filter(supported);
    if (row.columns !== undefined) next.columns = row.columns.filter(supported).map(column);
    return next;
  };
  const keys = locateObjects(text)
    .filter((o) => o.kind === 'item' || o.kind === 'item-prototype')
    .map((o) => valueAtPath(o.value, 'key'))
    .filter((k): k is string => typeof k === 'string');
  return {
    ...layout,
    completions: {
      macros: [...scopedMacros(text, nodeId), ...userMacros(text)],
      keys,
      hosts: templateHosts(text),
      triggers: locateObjects(text)
        .filter((o) => {
          if (!o.kind.startsWith('trigger') || o.nodeId === nodeId) return false;
          if (o.kind === 'trigger') return true;
          // Прототипы доступны только прототипам того же правила обнаружения.
          const all = locateObjects(text);
          const self = all.find((x) => x.nodeId === nodeId);
          return (
            self?.kind === 'trigger-prototype' &&
            all.some(
              (r) =>
                r.kind === 'lld' &&
                [self, o].every(
                  (x) => x.range.start >= r.range.start && x.range.end <= r.range.end,
                ),
            )
          );
        })
        .map((o) => ({
          name: String(valueAtPath(o.value, 'name') ?? ''),
          expression: String(valueAtPath(o.value, 'expression') ?? ''),
          recovery_expression: String(valueAtPath(o.value, 'recovery_expression') ?? ''),
        })),
    },
    tabs: layout.tabs.map((tab) => ({
      ...tab,
      sections: tab.sections.map((s) => ({ ...s, rows: s.rows.map(prepare) })),
    })),
  };
}

/** Значения для записи: изменённое поле, равное умолчанию (или пустое), убирается из файла. */
export function dropDefaults(
  layout: FormLayout,
  original: Record<string, FormValue>,
  current: Record<string, FormValue>,
): Record<string, FormValue> {
  const out = { ...current };
  for (const tab of layout.tabs) {
    for (const section of tab.sections) {
      for (const { path, defaultValue } of section.rows) {
        if (path === null || out[path] === original[path]) continue;
        const nested = path === 'valuemap.name' || path === 'master_item.key';
        if (
          (defaultValue !== undefined && (out[path] === defaultValue || out[path] === '')) ||
          (nested && out[path] === '')
        ) {
          delete out[path];
        }
      }
    }
  }
  return out;
}
