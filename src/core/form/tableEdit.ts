/**
 * Правки таблиц формы (Add / Remove / ячейка): чистая логика без DOM.
 *
 * Значение таблицы – массив записей по ключу `values[top]` (ключ плоский,
 * как в `buildValues`). Вложенные таблицы (условия/операции override,
 * `mappings` у value map) лежат внутри записи по точечному пути `field`.
 * Любая правка возвращает НОВЫЙ массив верхнего уровня – webview шлёт его
 * одним сообщением `edit` (путь `top`), так что в документ уходит вся
 * таблица целиком, как и в остальной модели черновика.
 */
import type { FormValue } from '../../../docs/contracts/view';

type Obj = { [key: string]: FormValue };

/** Шаг вглубь: запись `index` текущего массива → вложенный массив по `field`. */
export interface TableStep {
  index: number;
  field: string;
}

/** Адрес массива записей: ключ верхнего уровня + цепочка вложенных таблиц. */
export interface TableLoc {
  top: string;
  steps: TableStep[];
}

const isObj = (v: FormValue | undefined): v is Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

const asArray = (v: FormValue | undefined): FormValue[] => (Array.isArray(v) ? [...v] : []);

/** Значение по точечному пути внутри записи. */
export function getPath(rec: FormValue | undefined, path: string): FormValue | undefined {
  let cur: FormValue | undefined = rec;
  for (const key of path.split('.')) {
    if (!isObj(cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}

/** Копия записи с новым значением по точечному пути (`undefined` – удалить ключ). */
function setPath(rec: Obj, path: string, value: FormValue | undefined): Obj {
  const [head, ...rest] = path.split('.');
  const out: Obj = { ...rec };
  if (head === undefined) return out;
  if (rest.length === 0) {
    if (value === undefined) delete out[head];
    else out[head] = value;
    return out;
  }
  const child = isObj(out[head]) ? (out[head] as Obj) : {};
  out[head] = setPath(child, rest.join('.'), value);
  return out;
}

/** Применить `fn` к массиву по адресу `loc`; вернуть новый массив верхнего уровня. */
export function editArray(
  values: Record<string, FormValue>,
  loc: TableLoc,
  fn: (arr: FormValue[]) => FormValue[],
): FormValue[] {
  const walk = (arr: FormValue[], steps: TableStep[]): FormValue[] => {
    const [step, ...rest] = steps;
    if (step === undefined) return fn(arr);
    const next = [...arr];
    while (next.length <= step.index) next.push({});
    const rec: Obj = isObj(next[step.index]) ? (next[step.index] as Obj) : {};
    const inner = walk(asArray(getPath(rec, step.field)), rest);
    next[step.index] = setPath(rec, step.field, inner);
    return next;
  };
  return walk(asArray(values[loc.top]), loc.steps);
}

/** Добавить запись (по умолчанию – заготовка `seed`). */
export function addRow(
  values: Record<string, FormValue>,
  loc: TableLoc,
  seed: Obj = {},
): FormValue[] {
  return editArray(values, loc, (arr) => [...arr, { ...seed }]);
}

/** Удалить запись `index`. */
export function removeRow(
  values: Record<string, FormValue>,
  loc: TableLoc,
  index: number,
): FormValue[] {
  return editArray(values, loc, (arr) => arr.filter((_, i) => i !== index));
}

/**
 * Переставить запись `from` так, чтобы она оказалась перед записью, которая
 * сейчас стоит на `before` (`before === длина` – в конец). Индексы – до
 * удаления перетаскиваемой записи, как их видит пользователь на экране.
 */
export function moveRow(
  values: Record<string, FormValue>,
  loc: TableLoc,
  from: number,
  before: number,
): FormValue[] {
  return editArray(values, loc, (arr) => {
    if (from < 0 || from >= arr.length) return arr;
    const target = Math.max(0, Math.min(before, arr.length));
    if (target === from || target === from + 1) return arr; // на месте
    const next = [...arr];
    const [item] = next.splice(from, 1);
    next.splice(target > from ? target - 1 : target, 0, item as FormValue);
    return next;
  });
}

/**
 * Записать ячейку `leaf` записи `index`. Пустое значение необязательной
 * колонки удаляет ключ (значения по умолчанию в файл не пишутся);
 * `keepEmpty` (обязательная колонка) оставляет `''`. Если в файле значение
 * было списком (`parameters` шага препроцессинга), список из одного
 * элемента остаётся списком, а многоэлементный не трогается: одним полем
 * его не отредактировать без потерь.
 */
export function setCell(
  values: Record<string, FormValue>,
  loc: TableLoc,
  index: number,
  leaf: string,
  value: FormValue,
  keepEmpty = false,
): FormValue[] {
  return editArray(values, loc, (arr) => {
    const next = [...arr];
    while (next.length <= index) next.push({});
    const rec: Obj = isObj(next[index]) ? (next[index] as Obj) : {};
    const prev = rec[leaf];
    if (Array.isArray(prev)) {
      if (prev.length > 1) return next;
      next[index] = setPath(rec, leaf, value === '' ? [] : [value]);
      return next;
    }
    next[index] = setPath(rec, leaf, value === '' && !keepEmpty ? undefined : value);
    return next;
  });
}

/**
 * Запись `index` таблицы по адресу `loc` (или `undefined`). Только чтение:
 * массивы не копируются (функцию зовут для каждого поля при обновлении формы).
 */
export function recordAt(
  values: Record<string, FormValue>,
  loc: TableLoc,
  index: number,
): Record<string, FormValue> | undefined {
  let arr: FormValue | undefined = values[loc.top];
  for (const step of loc.steps) {
    if (!Array.isArray(arr)) return undefined;
    arr = getPath(arr[step.index], step.field);
  }
  if (!Array.isArray(arr)) return undefined;
  const rec = arr[index];
  return isObj(rec) ? rec : undefined;
}

/** Заменить запись `index` результатом `fn` (правка нескольких её ключей сразу). */
export function updateRow(
  values: Record<string, FormValue>,
  loc: TableLoc,
  index: number,
  fn: (record: Record<string, FormValue>) => Record<string, FormValue>,
): FormValue[] {
  return editArray(values, loc, (arr) => {
    const next = [...arr];
    while (next.length <= index) next.push({});
    next[index] = fn(isObj(next[index]) ? (next[index] as Obj) : {});
    return next;
  });
}
