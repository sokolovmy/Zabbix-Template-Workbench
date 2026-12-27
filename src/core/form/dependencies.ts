/**
 * Zabbix находит зависимость по name + expression + recovery_expression.
 * При правке выражения триггера копии в зависимостях обновляются тем же
 * применением (имя обновляет переименование, см. core/rename).
 */
import type { EditOp } from '../../../docs/contracts/edit';
import { locateObjects, valueAtPath, type LocatedObject } from './locate';

const KEYS = ['expression', 'recovery_expression'] as const;

/**
 * ≤5.2: внутри элемента триггер пишется коротко (`{last()}`), а зависимости
 * ссылаются на него полной записью (`{host:key.last()}`).
 */
export const fullExpression = (expression: string, host: string, key: string): string =>
  expression.replace(/\{(?=[a-z0-9_]+\()/g, () => `{${host}:${key}.`);

export function dependencyOps(
  text: string,
  located: LocatedObject,
  edited: Record<string, unknown>,
  original: Record<string, unknown>,
): EditOp[] {
  if (!located.kind.startsWith('trigger')) return [];
  if (KEYS.every((k) => edited[k] === original[k])) return [];
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const objects = locateObjects(text);
  const inside = (o: LocatedObject): boolean =>
    o.editPath.every((seg, i) => seg === located.editPath[i]);
  const item = objects.find((o) => o.kind.startsWith('item') && inside(o));
  const owner = objects.find((o) => o.kind === 'template' && inside(o));
  const full = (v: string): string =>
    item && owner
      ? fullExpression(
          v,
          str(valueAtPath(owner.value, 'template')),
          str(valueAtPath(item.value, 'key')),
        )
      : v;
  const before = (k: string): string =>
    k === 'name' ? str(valueAtPath(located.value, k)) : full(str(valueAtPath(located.value, k)));
  const ops: EditOp[] = [];
  for (const object of objects) {
    if (!object.kind.startsWith('trigger')) continue;
    const list = valueAtPath(object.value, 'dependencies');
    (Array.isArray(list) ? list : []).forEach((dep, i) => {
      const same = ['name', ...KEYS].every((k) => str(valueAtPath(dep, k)) === before(k));
      if (!same) return;
      for (const key of KEYS) {
        if (edited[key] === original[key]) continue;
        const path = [...object.editPath, 'dependencies', i, key];
        const value = full(str(edited[key]));
        ops.push(value ? { kind: 'set', path, value } : { kind: 'remove', path });
      }
    });
  }
  return ops;
}
