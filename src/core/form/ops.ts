/**
 * Правки формы → операции над файлом. Общий путь расширения и тестов:
 * составные поля, telemetry, особенности 5.x и зависимости триггеров.
 */
import { randomUUID } from 'node:crypto';
import type { EditOp } from '../../../docs/contracts/edit';
import { telemetryOps } from '../forms/telemetry';
import { dependencyOps } from './dependencies';
import { legacyOps } from './legacy';
import { createMissingParents, diffToOps, type LocatedObject } from './locate';

type Values = Parameters<typeof diffToOps>[0];

/** С 5.4 у value map есть `uuid`: новой строке формы его надо выдать. */
export function assignUuids(current: Values, original: Values, version: string | null): Values {
  const list = current['valuemaps'];
  if (Number(version) < 5.4 || !Array.isArray(list)) return current;
  const before = Array.isArray(original['valuemaps']) ? original['valuemaps'] : [];
  if (list.length <= before.length) return current;
  const valuemaps = list.map((map, i) => {
    const row = map as Record<string, unknown>;
    return i < before.length || row['uuid'] ? row : { uuid: randomUUID().replace(/-/g, ''), ...row };
  });
  return { ...current, valuemaps: valuemaps as unknown as Values[string] };
}

/** Операции по изменённым полям объекта (без сопутствующих правок). */
export function fieldOps(
  located: LocatedObject,
  current: Values,
  original: Values,
): EditOp[] {
  return createMissingParents(
    telemetryOps(diffToOps(original, current), original, current),
    located.value,
  ).map((op): EditOp => {
    // Пустой объект-ссылку (`valuemap: {}`) не оставляем.
    if (op.kind === 'remove' && (op.path[0] === 'valuemap' || op.path[0] === 'master_item')) {
      op = { kind: 'remove', path: [op.path[0]] };
    }
    const full = [...located.editPath, ...op.path];
    return op.kind === 'set'
      ? { kind: 'set', path: full, value: op.value }
      : { kind: 'remove', path: full };
  });
}

export function formOps(
  text: string,
  located: LocatedObject,
  current: Parameters<typeof diffToOps>[1],
  original: Parameters<typeof diffToOps>[0],
  version: string | null,
): EditOp[] {
  current = assignUuids(current, original, version);
  const ops = fieldOps(located, current, original);
  return [
    ...legacyOps(text, located, ops, current, original, version),
    ...dependencyOps(text, located, current, original),
  ];
}
