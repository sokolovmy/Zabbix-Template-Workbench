/**
 * Zabbix находит зависимость по name + expression + recovery_expression.
 * При правке выражения триггера копии в зависимостях обновляются тем же
 * применением (имя обновляет переименование, см. core/rename).
 */
import type { EditOp } from '../../../docs/contracts/edit';
import { locateObjects, valueAtPath, type LocatedObject } from './locate';

const KEYS = ['expression', 'recovery_expression'] as const;

export function dependencyOps(
  text: string,
  located: LocatedObject,
  edited: Record<string, unknown>,
  original: Record<string, unknown>,
): EditOp[] {
  if (!located.kind.startsWith('trigger')) return [];
  if (KEYS.every((k) => edited[k] === original[k])) return [];
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const before = (k: string): string => str(valueAtPath(located.value, k));
  const ops: EditOp[] = [];
  for (const object of locateObjects(text)) {
    if (!object.kind.startsWith('trigger')) continue;
    const list = valueAtPath(object.value, 'dependencies');
    (Array.isArray(list) ? list : []).forEach((dep, i) => {
      const same = ['name', ...KEYS].every((k) => str(valueAtPath(dep, k)) === before(k));
      if (!same) return;
      for (const key of KEYS) {
        if (edited[key] === original[key]) continue;
        const path = [...object.editPath, 'dependencies', i, key];
        const value = str(edited[key]);
        ops.push(value ? { kind: 'set', path, value } : { kind: 'remove', path });
      }
    });
  }
  return ops;
}
