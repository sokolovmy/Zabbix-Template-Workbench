/**
 * Zabbix 5.0/5.2: value maps глобальные (`zabbix_export.value_maps`), а вместо
 * тегов элементов – applications. Value maps редактируются в своей ветке;
 * здесь правки переносятся на место и тянут за собой ссылки.
 */
import { randomUUID } from 'node:crypto';
import type { EditOp } from '../../../docs/contracts/edit';
import type { FormLayout, FormRow, FormValue } from '../../../docs/contracts/view';
import { parseDocument } from '../document';
import { valueFromAst } from '../rules/ast';
import { asMap, fieldList, fieldNode, fieldString } from '../semantic/node';
import { locateObject, locateObjects, valueAtPath, type LocatedObject } from './locate';

export const isLegacy = (version: string | null): boolean =>
  version === '5.0' || version === '5.2';

const nameList = (id: string, label: string): FormRow => ({
  id,
  label,
  path: id,
  control: 'table',
  width: 'full',
  columns: [{ label: 'Name', path: 'name', control: 'text', required: true }],
});

/** Поля шаблона, появившиеся в 7.4. */
const TEMPLATE_74_ROWS: FormRow[] = [
  { id: 'readme', label: 'Readme', path: 'readme', control: 'textarea', width: 'full' },
  {
    id: 'wizard_ready',
    label: 'Wizard ready',
    path: 'wizard_ready',
    control: 'select',
    width: 'standard',
    options: [
      { value: 'NO', label: 'No' },
      { value: 'YES', label: 'Yes' },
    ],
  },
];

function withNewRows(layout: FormLayout, version: string | null): FormLayout {
  if (layout.kind !== 'template' || Number(version) < 7.4) return layout;
  const [first, ...rest] = layout.tabs;
  const [section, ...others] = first!.sections;
  const rows = [...section!.rows, ...TEMPLATE_74_ROWS];
  const tab = { ...first!, sections: [{ ...section!, rows }, ...others] };
  return { ...layout, tabs: [tab, ...rest] };
}

function withoutRow(layout: FormLayout, path: string): FormLayout {
  const tabs = layout.tabs.map((tab) => ({
    ...tab,
    sections: tab.sections.map((s) => ({ ...s, rows: s.rows.filter((r) => r.path !== path) })),
  }));
  return { ...layout, tabs };
}

/** Поля applications есть только в формах 5.0/5.2. */
export function legacyLayout(layout: FormLayout, version: string | null): FormLayout {
  const { kind } = layout;
  // Только 5.2: импорт отвергает это поле, хотя в схеме оно есть.
  if (version === '5.2' && kind === 'host-prototype') return withoutRow(layout, 'inventory_mode');
  if (!isLegacy(version) || !['template', 'item', 'item-prototype'].includes(kind)) {
    return withNewRows(layout, version);
  }
  // Value maps здесь глобальные и редактируются в своей ветке, не в шаблоне.
  const tabs = layout.tabs.filter((t) => t.id !== 'valuemap-tab');
  const rows = [nameList('applications', 'Applications')];
  if (kind === 'item-prototype') {
    rows.push(nameList('application_prototypes', 'Application prototypes'));
  }
  const tab = {
    id: 'applications-tab',
    label: 'Applications',
    sections: [{ id: 'applications', label: null, rows }],
  };
  const [first, ...rest] = tabs;
  return { ...layout, tabs: [first!, tab, ...rest] };
}

/** Типы шагов 5.0, у которых несколько параметров (по строке на каждый). */
const MULTI_PARAM = new Set([
  'REGEX',
  'IN_RANGE',
  'STR_REPLACE',
  'CSV_TO_JSON',
  'PROMETHEUS_PATTERN',
  'CHECK_REGEX_ERROR',
]);

type Step = Record<string, unknown>;

/** 5.0 хранит `params` строкой, формы работают со списком `parameters`. */
function stepToForm(step: Step): Step {
  const { params, ...rest } = step;
  if (typeof params !== 'string' || params === '') return rest;
  const multi = MULTI_PARAM.has(String(step['type']));
  return { ...rest, parameters: multi ? params.split('\n') : [params] };
}

function stepToFile(step: Step): Step {
  const { parameters, type, ...rest } = step;
  const list = Array.isArray(parameters) ? parameters : [parameters ?? ''];
  // `params` обязателен для импорта 5.0, даже пустой.
  return { type, params: list.join('\n'), ...rest };
}

function toForm(located: LocatedObject | null, version: string | null): LocatedObject | null {
  const steps = (located?.value as Step | undefined)?.['preprocessing'];
  if (version !== '5.0' || !located || !Array.isArray(steps)) return located;
  const preprocessing = steps.map((s) => stepToForm(s as Step));
  const value = { ...(located.value as object), preprocessing } as unknown as FormValue;
  return { ...located, value } as LocatedObject;
}

/** `locateObject`, знающий о ветке Value maps: у неё нет своего объекта. */
export function locateNode(
  text: string,
  nodeId: string,
  version: string | null,
): LocatedObject | null {
  if (nodeId !== 'valuemaps-root' || !isLegacy(version)) {
    return toForm(locateObject(text, nodeId), version);
  }
  const maps = locateObjects(text)
    .filter((o) => o.kind === 'valuemap')
    .map((o) => o.value);
  const value = { valuemaps: maps } as unknown as FormValue;
  return { nodeId, kind: 'valuemaps-root', editPath: ['zabbix_export'], value } as LocatedObject;
}

const names = (list: unknown): string[] =>
  (Array.isArray(list) ? list : [])
    .map((entry) => valueAtPath(entry, 'name'))
    .filter((n): n is string => typeof n === 'string' && n !== '');

/** Переименованные (на том же месте) и удалённые имена списка. */
function changes(before: string[], after: string[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  before.forEach((name, i) => {
    if (after.includes(name)) return;
    const next = before.length === after.length ? (after[i] ?? null) : null;
    out.set(name, next);
  });
  return out;
}

/** Любая правка шагов 5.0 пишет список целиком в формате файла. */
function preprocessingOps(
  located: LocatedObject,
  ops: EditOp[],
  edited: Record<string, unknown>,
): EditOp[] {
  const at = located.editPath.length;
  const others = ops.filter((op) => op.path[at] !== 'preprocessing');
  if (others.length === ops.length) return ops;
  const path = [...located.editPath, 'preprocessing'];
  const steps = (edited['preprocessing'] ?? []) as Step[];
  if (steps.length === 0) return [...others, { kind: 'remove', path }];
  const value = steps.map(stepToFile) as unknown as FormValue;
  return [...others, { kind: 'set', path, value } as EditOp];
}

const addedNames = (after: unknown, before: unknown): string[] =>
  names(after).filter((n) => !names(before).includes(n));

/**
 * Новая группа должна быть объявлена на верхнем уровне: `groups`, с 6.2 –
 * `template_groups` / `host_groups`; с 5.4 у объявления есть `uuid`.
 */
function declareGroups(
  text: string,
  added: string[],
  section: string,
  version: string | null,
): EditOp[] {
  if (added.length === 0) return [];
  const root = asMap(valueFromAst(parseDocument(text).document));
  const exp = root === null ? null : asMap(fieldNode(root, 'zabbix_export'));
  if (exp === null) return [];
  // Существующие записи переносятся как есть (их `uuid` менять нельзя).
  const declared = fieldList(exp, section).flatMap((group) => {
    const map = asMap(group);
    const name = map === null ? null : fieldString(map, 'name');
    if (map === null || name === null) return [];
    const uuid = fieldString(map, 'uuid');
    return [uuid === null ? { name } : { uuid, name }];
  });
  const missing = added.filter((n) => !declared.some((g) => g.name === n));
  if (missing.length === 0) return [];
  const created = missing.map((name) =>
    Number(version) >= 5.4 ? { uuid: randomUUID().replace(/-/g, ''), name } : { name },
  );
  const value = [...declared, ...created] as unknown as FormValue;
  return [{ kind: 'set', path: ['zabbix_export', section], value } as EditOp];
}

export function legacyOps(
  text: string,
  located: LocatedObject,
  ops: EditOp[],
  edited: Record<string, unknown>,
  original: Record<string, unknown>,
  version: string | null,
): EditOp[] {
  const newer = Number(version) >= 6.2;
  if (located.kind === 'template') {
    const added = addedNames(edited['groups'], original['groups']);
    ops = [...ops, ...declareGroups(text, added, newer ? 'template_groups' : 'groups', version)];
  }
  if (located.kind === 'host-prototype') {
    const linked = (list: unknown): unknown =>
      (Array.isArray(list) ? list : []).map((link) => valueAtPath(link, 'group') ?? null);
    const added = addedNames(linked(edited['group_links']), linked(original['group_links']));
    ops = [...ops, ...declareGroups(text, added, newer ? 'host_groups' : 'groups', version)];
  }
  // applications убраны в 5.4, value maps стали шаблонными там же.
  if (!isLegacy(version)) return ops;
  if (version === '5.0') ops = preprocessingOps(located, ops, edited);
  const template = located.editPath.slice(0, 3);
  const inTemplate = (o: LocatedObject): boolean => template.every((s, i) => o.editPath[i] === s);
  const items = locateObjects(text).filter((o) => o.kind.startsWith('item'));

  if (located.kind.startsWith('item')) {
    // Приложение элемента должно быть объявлено в шаблоне, иначе импорт не пройдёт.
    const owner = locateObjects(text).find((o) => o.kind === 'template' && inTemplate(o));
    const declared = names(valueAtPath(owner?.value ?? null, 'applications'));
    const missing = names(edited['applications']).filter((n) => !declared.includes(n));
    if (!owner || missing.length === 0) return ops;
    const value = [...declared, ...new Set(missing)].map((name) => ({ name }));
    return [...ops, { kind: 'set', path: [...owner.editPath, 'applications'], value }];
  }
  const isMap = located.kind === 'valuemap' || located.kind === 'valuemaps-root';
  if (!isMap && located.kind !== 'template') return ops;

  const result = ops.map((op) => {
    const at = located.editPath.length;
    if (located.kind !== 'valuemaps-root' || op.path[at] !== 'valuemaps') return op;
    return { ...op, path: ['zabbix_export', 'value_maps', ...op.path.slice(at + 1)] };
  });
  const apps = changes(names(original['applications']), names(edited['applications']));
  const list = (v: Record<string, unknown>): string[] =>
    names(located.kind === 'valuemap' ? [v] : v['valuemaps']);
  const maps = changes(list(original), list(edited));
  for (const item of items) {
    const own = names(valueAtPath(item.value, 'applications'));
    if (!isMap && inTemplate(item) && own.some((n) => apps.has(n))) {
      const value = own
        .map((n) => (apps.has(n) ? apps.get(n) : n))
        .filter((n): n is string => typeof n === 'string')
        .map((name) => ({ name }));
      const path = [...item.editPath, 'applications'];
      result.push(value.length ? { kind: 'set', path, value } : { kind: 'remove', path });
    }
    const map = valueAtPath(item.value, 'valuemap.name');
    const renamed = typeof map === 'string' ? maps.get(map) : undefined;
    if (renamed) {
      result.push({ kind: 'set', path: [...item.editPath, 'valuemap', 'name'], value: renamed });
    }
  }
  return result;
}
