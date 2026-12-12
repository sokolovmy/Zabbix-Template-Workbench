/**
 * PHP-семантика scalars и массивов для хуков схем (порт helper'ов Zabbix
 * на коммит `zabbix.lock`). Валидатор всегда видит данные до конвертации
 * имён констант, поэтому сравнения наследуют нестрогий `==` из switch/if.
 */
import type { ValueMapNode, ValueNode, ValueScalar } from '../../../../docs/contracts/diagnostics';

/** `(string)$value` по правилам PHP (см. `phpStr` в движке). */
export function phpStr(value: ValueScalar): string {
  if (typeof value === 'string') return value;
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? '1' : '';
  return String(value);
}

/** `isset($data[$key]) && is_scalar` -> строка; контейнер/нет ключа – `''`. */
export function strAt(data: ValueMapNode, key: string): string {
  const node = data.entries.get(key);
  return node && node.kind === 'scalar' ? phpStr(node.value) : '';
}

/** `array_key_exists($key, $data)`. */
export function hasKey(data: ValueMapNode, key: string): boolean {
  return data.entries.has(key);
}

/** Скалярное значение ключа карты; undefined – ключа нет или это контейнер. */
export function scalarAt(data: ValueMapNode, key: string): ValueScalar | undefined {
  if (!data.entries.has(key)) return undefined;
  const node = data.entries.get(key)!;
  return node.kind === 'scalar' ? node.value : undefined;
}

/** Числовая строка по PHP 8 (leading/trailing whitespace допускается). */
const NUMERIC = /^\s*[+-]?(\d+\.?\d*([eE][+-]?\d+)?|\.\d+([eE][+-]?\d+)?)\s*$/;

/** `null` – значение не число; иначе числовое сравнение `==` с int-константой. */
function phpNumber(value: Exclude<ValueScalar, null>): number | null {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return NUMERIC.test(value) ? Number(value) : null;
}

/**
 * Нестрогий `==` скаляра с константой PHP (`switch`/`if` валидаторов).
 * Отличие от PHP осознанное: отсутствующий ключ (null) не равен `0`,
 * т.к. движок-коллектор доходит до хуков и на файлах, где PHP уже упал.
 */
export function eq(value: ValueScalar | undefined, constant: string | number): boolean {
  if (value === undefined || value === null) return false;
  if (typeof constant === 'number' || NUMERIC.test(constant)) {
    const num = phpNumber(value);
    return num !== null && num === Number(constant);
  }
  if (typeof value === 'string') return value === constant;
  return phpStr(value) === constant;
}

/** Порт `zbx_is_int` (func.inc.php) для скаляров парсера. */
export function zbxIsInt(value: ValueScalar | undefined): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'boolean') return value;
  const s = String(value);
  return /^\d+$/.test(s) || /^\-?\d{1,20}$/.test(s);
}

/** `empty($data)` для узла данных (пустой массив, `'0'`, `''`, `0`, `null`, `false`). */
export function isEmptyData(node: ValueNode): boolean {
  if (node.kind === 'map') return node.keys.length === 0;
  if (node.kind === 'list') return node.items.length === 0;
  const v = node.value;
  return v === '' || v === null || v === false || v === 0 || v === '0';
}

/** `[]` в терминах `ValueNode` (пустой список – PHP-пустой массив). */
export function emptyArrayNode(range: ValueNode['range']): ValueNode {
  return { kind: 'list', range, items: [] };
}

/** Пустая карта – эквивалент `array()` для хелперов-строителей правил. */
export function emptyMap(): ValueMapNode {
  return { kind: 'map', range: null, entries: new Map(), keys: [] };
}
