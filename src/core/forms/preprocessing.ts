/**
 * Шаги препроцессинга: типы по группам и поля параметров каждого типа –
 * как в Zabbix 8.2 (эталон `test/reference/ui/item-Preprocessing.html`:
 * `preprocessing-steps-parameters-*-tmpl`, группы списка типов, схема
 * 8.2 для `parameters`/`error_handler`).
 *
 * В файле `parameters` – список строк; сколько их и что означает каждая,
 * определяет тип шага. У типов без параметров ключа `parameters` быть не
 * должно (схема), у части типов нет и «Custom on fail».
 */
import type { FormOption } from '../../contracts/view';

/** Какое поле рисовать. */
export type StepFieldKind = 'text' | 'select' | 'checkbox' | 'code';

export interface StepField {
  kind: StepFieldKind;
  label: string;
  placeholder?: string;
  options?: FormOption[];
  /** Класс ширины поля (`zbx-step-w-*`); без него – тянется. */
  width?: 'xs' | 'sm' | 'md';
  /** Значение по умолчанию для нового шага. */
  default: string;
  /** Показывать поле, когда `parameters[param]` равно `equals` / не равно `notEquals`. */
  showIf?: { param: number; equals?: string; notEquals?: string };
}

export interface StepSpec {
  fields: StepField[];
  /**
   * Параметры повторяются группами из `fields.length` значений
   * (SNMP walk to JSON: имя / префикс OID / формат), с Add и Remove.
   */
  repeat?: boolean;
}

const text = (label: string, placeholder: string, extra: Partial<StepField> = {}): StepField => ({
  kind: 'text',
  label,
  placeholder,
  default: '',
  ...extra,
});

const SNMP_FORMATS: FormOption[] = [
  { value: '0', label: 'Unchanged' },
  { value: '1', label: 'UTF-8 from Hex-STRING' },
  { value: '2', label: 'MAC from Hex-STRING' },
  { value: '3', label: 'Integer from BITS' },
];

const PROMETHEUS_OUTPUTS: FormOption[] = [
  'value',
  'label',
  'sum',
  'min',
  'max',
  'avg',
  'count',
].map((value) => ({ value, label: value }));

const NOT_SUPPORTED_MODES: FormOption[] = [
  { value: '-1', label: 'any error' },
  { value: '0', label: 'error matches' },
  { value: '1', label: 'error does not match' },
];

const pattern = (): StepSpec => ({ fields: [text('Pattern', 'pattern')] });
const patternOutput = (): StepSpec => ({
  fields: [text('Pattern', 'pattern'), text('Output', 'output')],
});
const jsonPath = (): StepSpec => ({ fields: [text('JSON path', '$.path.to.node')] });
const xpath = (): StepSpec => ({ fields: [text('XPath', 'XPath')] });
const trim = (): StepSpec => ({
  fields: [text('List of characters', 'list of characters', { width: 'md' })],
});

/** Поля параметров по типу шага. Нет записи – у типа нет параметров. */
export const STEP_SPECS: Record<string, StepSpec> = {
  MULTIPLIER: { fields: [text('Number', 'number', { width: 'md' })] },
  RTRIM: trim(),
  LTRIM: trim(),
  TRIM: trim(),
  REGEX: patternOutput(),
  XMLPATH: xpath(),
  JSONPATH: jsonPath(),
  IN_RANGE: { fields: [text('Min', 'min'), text('Max', 'max')] },
  MATCHES_REGEX: pattern(),
  NOT_MATCHES_REGEX: pattern(),
  CHECK_JSON_ERROR: jsonPath(),
  CHECK_XML_ERROR: xpath(),
  CHECK_REGEX_ERROR: patternOutput(),
  CHECK_NOT_SUPPORTED: {
    fields: [
      { kind: 'select', label: 'Error', options: NOT_SUPPORTED_MODES, default: '-1' },
      text('Pattern', 'pattern', { showIf: { param: 0, notEquals: '-1' } }),
    ],
  },
  DISCARD_UNCHANGED_HEARTBEAT: { fields: [text('Seconds', 'seconds', { width: 'md' })] },
  JAVASCRIPT: { fields: [{ kind: 'code', label: 'Script', default: '' }] },
  PROMETHEUS_PATTERN: {
    fields: [
      text('Pattern', 'pattern'),
      { kind: 'select', label: 'Output', options: PROMETHEUS_OUTPUTS, default: 'value' },
      text('Label', 'label', { showIf: { param: 1, equals: 'label' } }),
    ],
  },
  PROMETHEUS_TO_JSON: pattern(),
  CSV_TO_JSON: {
    fields: [
      text('Delimiter', 'delimiter', { width: 'xs', default: ',' }),
      text('Qualifier', 'qualifier', { width: 'xs' }),
      { kind: 'checkbox', label: 'With header row', default: '1' },
    ],
  },
  STR_REPLACE: {
    fields: [text('Search string', 'search string'), text('Replacement', 'replacement')],
  },
  SNMP_WALK_VALUE: {
    fields: [
      text('OID', 'OID'),
      { kind: 'select', label: 'Format', options: SNMP_FORMATS, default: '0' },
    ],
  },
  SNMP_WALK_TO_JSON: {
    repeat: true,
    fields: [
      text('Field name', 'Field name'),
      text('OID prefix', 'OID prefix'),
      { kind: 'select', label: 'Format', options: SNMP_FORMATS, default: '0' },
    ],
  },
  SNMP_GET_VALUE: {
    fields: [{ kind: 'select', label: 'Format', options: SNMP_FORMATS, default: '0' }],
  },
};

/** Типы, у которых нет «Custom on fail» (схема 8.2: `error_handler`). */
const NO_ON_FAIL = new Set([
  'CHECK_NOT_SUPPORTED',
  'DISCARD_UNCHANGED',
  'DISCARD_UNCHANGED_HEARTBEAT',
  'JAVASCRIPT',
  'LTRIM',
  'RTRIM',
  'STR_REPLACE',
  'TRIM',
]);

/** У типа есть «Custom on fail». Неизвестный/пустой тип – есть (не прячем поле). */
export const stepSupportsOnFail = (type: string): boolean => !NO_ON_FAIL.has(type);

/** `parameters` по умолчанию для нового шага типа `type`; `undefined` – ключа быть не должно. */
export function defaultParameters(type: string): string[] | undefined {
  const spec = STEP_SPECS[type];
  if (spec === undefined) return undefined;
  return spec.fields.map((field) => field.default);
}

/** Показывать ли поле при текущих параметрах шага. */
export function fieldVisible(field: StepField, params: string[]): boolean {
  const cond = field.showIf;
  if (cond === undefined) return true;
  const actual = params[cond.param] ?? '';
  if (cond.equals !== undefined) return actual === cond.equals;
  if (cond.notEquals !== undefined) return actual !== cond.notEquals;
  return true;
}

type Rec = { [key: string]: unknown };

/** Смена типа шага: новые параметры по умолчанию, «Custom on fail» – если тип его поддерживает. */
export function changeStepType(record: Rec, type: string): Rec {
  const next: Rec = { ...record, type };
  const params = defaultParameters(type);
  if (params === undefined) delete next.parameters;
  else next.parameters = params;
  if (!stepSupportsOnFail(type)) {
    delete next.error_handler;
    delete next.error_handler_params;
  }
  return next;
}

/** Текущие параметры шага как список строк. */
export const stepParams = (record: Rec): string[] =>
  Array.isArray(record.parameters)
    ? record.parameters.map((item) => (item === null || item === undefined ? '' : String(item)))
    : typeof record.parameters === 'string'
      ? [record.parameters]
      : [];

/** Записать параметр `index`; список дополняется пустыми строками. */
export function setStepParam(record: Rec, index: number, value: string): Rec {
  const params = stepParams(record);
  while (params.length <= index) params.push('');
  params[index] = value;
  return { ...record, parameters: params };
}

/** Добавить группу параметров (SNMP walk to JSON). */
export function addStepGroup(record: Rec, type: string): Rec {
  const spec = STEP_SPECS[type];
  if (spec === undefined || spec.repeat !== true) return record;
  return { ...record, parameters: [...stepParams(record), ...spec.fields.map((f) => f.default)] };
}

/** Удалить группу `group` (по `fields.length` значений). */
export function removeStepGroup(record: Rec, type: string, group: number): Rec {
  const spec = STEP_SPECS[type];
  if (spec === undefined || spec.repeat !== true) return record;
  const size = spec.fields.length;
  const params = stepParams(record);
  params.splice(group * size, size);
  return { ...record, parameters: params };
}
