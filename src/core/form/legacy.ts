/**
 * Zabbix 5.0/5.2: value maps глобальные (`zabbix_export.value_maps`), а вместо
 * тегов элементов – applications. Форма шаблона показывает общие value maps
 * как свои; здесь правки переносятся на место и тянут за собой ссылки.
 */
import type { EditOp } from '../../../docs/contracts/edit';
import type { FormLayout, FormRow, FormValue } from '../../../docs/contracts/view';
import { locateObjects, valueAtPath, type LocatedObject } from './locate';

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

/** Поля applications есть только в формах 5.0/5.2. */
export function legacyLayout(layout: FormLayout, version: string | null): FormLayout {
  const { kind } = layout;
  if (!isLegacy(version) || !['template', 'item', 'item-prototype'].includes(kind)) return layout;
  const rows = [nameList('applications', 'Applications')];
  if (kind === 'item-prototype') {
    rows.push(nameList('application_prototypes', 'Application prototypes'));
  }
  const tab = {
    id: 'applications-tab',
    label: 'Applications',
    sections: [{ id: 'applications', label: null, rows }],
  };
  const [first, ...rest] = layout.tabs;
  return { ...layout, tabs: [first!, tab, ...rest] };
}

/** Значения объекта для формы. */
export function legacyValue(text: string, located: LocatedObject, version: string | null): FormValue {
  if (!isLegacy(version) || located.kind !== 'template') return located.value as FormValue;
  const maps = locateObjects(text)
    .filter((o) => o.kind === 'valuemap')
    .map((o) => o.value);
  return { ...(located.value as object), valuemaps: maps } as unknown as FormValue;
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

export function legacyOps(
  text: string,
  located: LocatedObject,
  ops: EditOp[],
  edited: Record<string, unknown>,
  original: Record<string, unknown>,
  version: string | null,
): EditOp[] {
  // applications убраны в 5.4, value maps стали шаблонными там же.
  if (!isLegacy(version)) return ops;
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
  if (located.kind !== 'template') return ops;

  const result = ops.map((op) => {
    const at = located.editPath.length;
    if (op.path[at] !== 'valuemaps') return op;
    return { ...op, path: ['zabbix_export', 'value_maps', ...op.path.slice(at + 1)] };
  });
  const apps = changes(names(original['applications']), names(edited['applications']));
  const maps = changes(names(original['valuemaps']), names(edited['valuemaps']));
  for (const item of items) {
    const own = names(valueAtPath(item.value, 'applications'));
    if (inTemplate(item) && own.some((n) => apps.has(n))) {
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
