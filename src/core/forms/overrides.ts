/**
 * Приведение `overrides` после правки в форме к виду, который принимает импорт
 * Zabbix: обязательный `step`, нет полей, неприменимых к выбранному объекту
 * или типу расчёта, нет пустых списков.
 */
import type { FormValue } from '../../../docs/contracts/view';

type Obj = Record<string, FormValue>;

const isObj = (v: FormValue | undefined): v is Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v: FormValue | undefined): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Поле операции → объекты, для которых оно допустимо (условия `if` схемы). */
const APPLIES: Record<string, string[]> = {
  status: ['ITEM_PROTOTYPE', 'TRIGGER_PROTOTYPE', 'HOST_PROTOTYPE', 'LLD_RULE_PROTOTYPE'],
  delay: ['ITEM_PROTOTYPE', 'LLD_RULE_PROTOTYPE'],
  history: ['ITEM_PROTOTYPE'],
  trends: ['ITEM_PROTOTYPE'],
  severity: ['TRIGGER_PROTOTYPE'],
  tags: ['ITEM_PROTOTYPE', 'TRIGGER_PROTOTYPE', 'HOST_PROTOTYPE'],
  templates: ['HOST_PROTOTYPE'],
  inventory_mode: ['HOST_PROTOTYPE'],
};

function dropEmptyLists(record: Obj, keys: string[]): void {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value) && value.length === 0) delete record[key];
  }
}

/** Метки формулы: A…Z, AA… – первая свободная. */
export function nextLabel(used: Set<string>): string {
  for (let n = 1; ; n++) {
    let label = '';
    for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) {
      label = String.fromCharCode(65 + ((i - 1) % 26)) + label;
    }
    if (!used.has(label)) return label;
  }
}

/** Выражение, по которому Zabbix объединяет условия без Custom expression. */
export function formulaPreview(evaltype: string, conditions: Obj[]): string {
  const used = new Set(conditions.map((c) => String(c['formulaid'] ?? '')));
  const groups = new Map<string, string[]>();
  conditions.forEach((c, i) => {
    let label = String(c['formulaid'] ?? '');
    if (!label) used.add((label = nextLabel(used)));
    // And/Or: условия с одним макросом (колонкой) – через or, группы – через and.
    const key = evaltype === 'AND_OR' ? String(c['macro'] ?? c['column'] ?? '') : String(i);
    groups.set(key, [...(groups.get(key) ?? []), label]);
  });
  const parts = [...groups.values()].map((g) =>
    g.length > 1 && groups.size > 1 ? `(${g.join(' or ')})` : g.join(' or '),
  );
  return parts.join(evaltype === 'OR' ? ' or ' : ' and ');
}

/** `always` – версии до 7.0: `formulaid` обязателен при любом типе расчёта. */
function normalizeFilter(filter: Obj, always: boolean): Obj {
  const out = { ...filter };
  const formula = out['evaltype'] === 'FORMULA';
  if (!formula && !always) delete out['formula'];
  if (Array.isArray(out['conditions'])) {
    const used = new Set(list(out['conditions']).map((c) => String(c['formulaid'] ?? '')));
    out['conditions'] = list(out['conditions']).map((condition) => {
      const next = { ...condition };
      if (!formula && !always) delete next['formulaid'];
      else if (!next['formulaid']) {
        const label = nextLabel(used);
        used.add(label);
        next['formulaid'] = label;
      }
      return next;
    });
  }
  dropEmptyLists(out, ['conditions']);
  return out;
}

function normalizeOperation(operation: Obj): Obj {
  const out = { ...operation };
  const object = String(out['operationobject'] ?? 'ITEM_PROTOTYPE');
  for (const [key, objects] of Object.entries(APPLIES)) {
    if (!objects.includes(object)) delete out[key];
  }
  dropEmptyLists(out, ['tags', 'templates']);
  return out;
}

/**
 * `step` сохраняется, пока порядок по нему не нарушен; новому override – следующий
 * номер. После перестановки все номера выдаются заново по порядку.
 */
function withSteps(overrides: Obj[]): Obj[] {
  let last = 0;
  let ordered = true;
  const kept = overrides.map((override) => {
    const step = override['step'] === undefined ? last + 1 : Number(override['step']);
    if (!(step > last)) ordered = false;
    last = step;
    return { ...override, step: override['step'] ?? String(step) };
  });
  return ordered ? kept : kept.map((override, i) => ({ ...override, step: String(i + 1) }));
}

export function normalizeOverrides(value: FormValue, version: string | null): FormValue {
  const always = version !== null && parseFloat(version) < 7;
  return withSteps(
    list(value).map((override) => {
      const out = { ...override };
      if (isObj(out['filter'])) {
        const filter = normalizeFilter(out['filter'], always);
        if (Object.keys(filter).length > 0) out['filter'] = filter;
        else delete out['filter'];
      }
      if (Array.isArray(out['operations']))
        out['operations'] = list(out['operations']).map(normalizeOperation);
      dropEmptyLists(out, ['operations']);
      return out;
    }),
  );
}

/**
 * То же для фильтров самого объекта: фильтр правила обнаружения (`filter.*`) и
 * Telemetry query (`query.filter.*`) лежат в форме плоскими путями. Фильтр,
 * который пользователь не менял, не трогается.
 */
export function normalizeObjectFilters(
  original: Record<string, FormValue>,
  current: Record<string, FormValue>,
  version: string | null,
): Record<string, FormValue> {
  const keys = ['evaltype', 'formula', 'conditions'];
  const always = version !== null && parseFloat(version) < 7;
  const out = { ...current };
  for (const prefix of ['filter.', 'query.filter.']) {
    if (keys.every((k) => current[prefix + k] === original[prefix + k])) continue;
    const filter: Obj = {};
    for (const key of keys) {
      const value = current[prefix + key];
      if (value !== undefined) filter[key] = value;
    }
    const normalized = normalizeFilter(filter, always);
    for (const key of keys) {
      const value = normalized[key];
      // Пустой список после удаления всех условий остаётся правкой, а не пропадает.
      if (value !== undefined) out[prefix + key] = value;
      else if (key !== 'conditions') delete out[prefix + key];
    }
  }
  return out;
}
