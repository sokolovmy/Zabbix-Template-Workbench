/**
 * S2: аксессоры `ValueNode` (контракт V1) – чтение нормализованных данных
 * файла без мутаций. Позиции – UTF-16-диапазоны узлов (`node.range`).
 */
import { xmlItemName } from '../form/locate';
import type { RefRange } from '../../../docs/contracts/refs';
import type { ValueListNode, ValueMapNode, ValueNode } from '../../../docs/contracts/diagnostics';

export function asMap(node: ValueNode | null | undefined): ValueMapNode | null {
  return node !== null && node !== undefined && node.kind === 'map' ? node : null;
}

export function asList(node: ValueNode | null | undefined): ValueListNode | null {
  return node !== null && node !== undefined && node.kind === 'list' ? node : null;
}

/** Значение скалярного поля-строки; null – нет поля/не строка. */
export function fieldString(map: ValueMapNode, key: string): string | null {
  const node = map.entries.get(key);
  if (node !== undefined && node.kind === 'scalar' && typeof node.value === 'string') {
    return node.value;
  }
  return null;
}

export function fieldNode(map: ValueMapNode, key: string): ValueNode | undefined {
  return map.entries.get(key);
}

/** Элементы списка-поля; пусто – нет поля или не список. */
export function fieldList(map: ValueMapNode, key: string): ValueNode[] {
  const node = map.entries.get(key);
  const list = asList(node);
  if (list !== null) return list.items;
  // XML: список – объект с повторяющимися тегами `item`, `item1`, `item2`…
  if (node?.kind !== 'map') return [];
  const tag = xmlItemName(key);
  return node.keys.every((k) => k.replace(/\d+$/, '') === tag)
    ? node.keys.map((k) => node.entries.get(k)!)
    : [];
}

/**
 * Диапазон узла; null – синтезированный/implicit узел. У скаляров – диапазон
 * контента (`valueRange`, без кавычек), у контейнеров – полный охват.
 */
export function rangeOf(node: ValueNode | null | undefined): RefRange | null {
  if (node === null || node === undefined || node.range === null) {
    return null;
  }
  if (node.kind === 'scalar') {
    return node.valueRange ?? node.range;
  }
  return node.range;
}

/** Диапазон поля-скаляра; null – нет поля или без позиции. */
export function fieldRange(map: ValueMapNode, key: string): RefRange | null {
  return rangeOf(map.entries.get(key));
}
