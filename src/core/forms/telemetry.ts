/**
 * Telemetry query (8.0): наборы колонок, операторы и приведение значений формы к
 * правилам Zabbix (`CTelemetryHelper`, `CItemTypeTelemetryQuery`).
 */
import type {
  FormOption,
  FormValue,
  TableColumn,
  VisibleCondition,
} from '../../../docs/contracts/view';
import type { EditOp } from '../../../docs/contracts/edit';

const words = (s: string): string[] => s.split(' ');

/** Колонки-словари: требуют `attribute_key`. */
const COMPLEX = words(
  'SpanAttributes Events.Attributes LogAttributes ResourceAttributes ScopeAttributes Attributes Exemplars.FilteredAttributes',
);
const NUMERIC = words(
  'Timestamp Duration TraceFlags SeverityNumber ScopeDroppedAttrCount StartTimeUnix TimeUnix Value Flags Exemplars.Value AggregationTemporality IsMonotonic Count Sum Min Max Scale ZeroCount PositiveOffset NegativeOffset',
);

const TRACES = words(
  'Timestamp TraceId SpanId ParentSpanId TraceState SpanName SpanKind ServiceName ResourceAttributes SpanAttributes ScopeName ScopeVersion Duration StatusCode StatusMessage',
);
const LOGS = words(
  'Timestamp TraceId SpanId TraceFlags SeverityText SeverityNumber ServiceName Body ResourceSchemaUrl ScopeSchemaUrl ScopeName ScopeVersion ResourceAttributes ScopeAttributes LogAttributes EventName',
);
const METRIC_COMMON = words(
  'ResourceAttributes ResourceSchemaUrl ScopeName ScopeVersion ScopeAttributes ScopeDroppedAttrCount ScopeSchemaUrl ServiceName MetricName MetricDescription MetricUnit Attributes StartTimeUnix TimeUnix Flags',
);
/** Собственные колонки metric points: в выборке и условиях / в агрегатах. */
const METRIC_OWN: Record<string, [string, string]> = {
  SUM: ['Value AggregationTemporality IsMonotonic', 'Value'],
  GAUGE: ['Value', 'Value'],
  HISTOGRAM: ['Count Sum Min Max AggregationTemporality', 'Count Sum Min Max'],
  EXPONENTIAL_HISTOGRAM: [
    'Count Sum Scale ZeroCount PositiveOffset NegativeOffset Min Max AggregationTemporality',
    'Count Sum Scale ZeroCount PositiveOffset NegativeOffset Min Max',
  ],
};

export type TelemetrySection = 'columns' | 'aggregated' | 'conditions';

export function telemetryColumns(
  section: TelemetrySection,
  signal: string,
  metric: string,
): string[] {
  let names: string[];
  if (signal === 'METRICS') {
    const [own, aggregated] = METRIC_OWN[metric] ?? METRIC_OWN['SUM']!;
    if (section === 'aggregated') {
      names = ['ScopeDroppedAttrCount', 'StartTimeUnix', 'TimeUnix', ...words(aggregated)];
    } else {
      names = [...METRIC_COMMON, ...words(own)];
      if (section === 'conditions') names.push('Exemplars.FilteredAttributes', 'Exemplars.Value');
    }
  } else if (section === 'aggregated') {
    names = ['Timestamp', signal === 'LOGS' ? 'SeverityNumber' : 'Duration'];
  } else {
    names = [...(signal === 'LOGS' ? LOGS : TRACES)];
    if (section === 'conditions' && signal !== 'LOGS')
      names.push('Events.Attributes', 'Events.Name');
  }
  return names.sort();
}

const OPERATORS: FormOption[] = [
  { value: 'EQUAL', label: 'equals' },
  { value: 'NOT_EQUAL', label: 'does not equal' },
  { value: 'LIKE', label: 'contains' },
  { value: 'NOT_LIKE', label: 'does not contain' },
  { value: 'EXISTS', label: 'exists' },
  { value: 'GREATER_OR_EQUAL', label: 'is greater than or equals' },
  { value: 'LESS_OR_EQUAL', label: 'is less than or equals' },
];

/** Операторы, допустимые для типа колонки. */
export function telemetryOperators(column: string): FormOption[] {
  const allowed = COMPLEX.includes(column)
    ? ['EQUAL', 'NOT_EQUAL', 'EXISTS']
    : NUMERIC.includes(column)
      ? ['EQUAL', 'NOT_EQUAL', 'GREATER_OR_EQUAL', 'LESS_OR_EQUAL']
      : ['EQUAL', 'NOT_EQUAL', 'LIKE', 'NOT_LIKE'];
  return OPERATORS.filter((o) => allowed.includes(o.value));
}

/** Все имена раздела – статический список раскладки; по выбору его сужает рендер. */
const allOptions = (section: TelemetrySection): FormOption[] =>
  [
    ...new Set(
      ['TRACES', 'LOGS', ...Object.keys(METRIC_OWN)].flatMap((kind) =>
        kind in METRIC_OWN
          ? telemetryColumns(section, 'METRICS', kind)
          : telemetryColumns(section, kind, 'SUM'),
      ),
    ),
  ]
    .sort()
    .map((name) => ({ value: name, label: name }));

const complexColumn: VisibleCondition = { field: 'column', in: COMPLEX };
const keyName: TableColumn = {
  label: 'Key name',
  path: 'attribute_key',
  control: 'text',
  visibleIf: complexColumn,
};

export const telemetrySelectedColumns: TableColumn[] = [
  {
    label: 'Name',
    path: 'column',
    control: 'select',
    telemetry: 'columns',
    options: allOptions('columns'),
    required: true,
  },
  keyName,
];

export const telemetryAggregatedColumns: TableColumn[] = [
  {
    label: 'Function',
    path: 'function',
    control: 'select',
    defaultValue: 'COUNT',
    options: ['min', 'max', 'avg', 'count', 'sum', 'percentile'].map((f) => ({
      value: f.toUpperCase(),
      label: f,
    })),
  },
  {
    label: 'Column',
    path: 'column',
    control: 'select',
    telemetry: 'aggregated',
    options: allOptions('aggregated'),
    visibleIf: { field: 'function', ne: 'COUNT' },
  },
  {
    label: 'Percentile',
    path: 'parameters',
    control: 'number',
    visibleIf: { field: 'function', eq: 'PERCENTILE' },
  },
  { label: 'Alias', path: 'alias', control: 'text', required: true },
];

export const telemetryConditionColumns: TableColumn[] = [
  { label: 'Label', path: 'formulaid', control: 'text' },
  {
    label: 'Column',
    path: 'column',
    control: 'select',
    telemetry: 'conditions',
    options: allOptions('conditions'),
    required: true,
  },
  keyName,
  {
    label: 'Operator',
    path: 'operator',
    control: 'select',
    telemetry: 'operator',
    options: OPERATORS,
    defaultValue: 'EQUAL',
  },
  {
    label: 'Value',
    path: 'value',
    control: 'text',
    visibleIf: { field: 'operator', ne: 'EXISTS' },
  },
];

type Values = Record<string, FormValue>;
type Obj = Record<string, FormValue>;

const rows = (v: FormValue | undefined): Obj[] | null =>
  Array.isArray(v) ? (v.filter((r) => r !== null && typeof r === 'object') as Obj[]) : null;

/** Убирает неприменимые поля записей. Объект без правок запроса не трогается. */
export function normalizeTelemetry(original: Values, current: Values): Values {
  const keys = new Set([...Object.keys(original), ...Object.keys(current)]);
  const touched = [...keys].some(
    (k) => (k === 'type' || k.startsWith('query.')) && original[k] !== current[k],
  );
  if (!touched) return current;
  const out = { ...current };
  if (out['type'] !== 'TELEMETRY_QUERY') {
    if (original['type'] !== 'TELEMETRY_QUERY') return current;
    for (const key of Object.keys(out)) {
      if (
        key.startsWith('query.') ||
        ['time_shift', 'lookback_limit', 'granularity'].includes(key)
      ) {
        delete out[key];
      }
    }
    return out;
  }
  if (out['query.signal_type'] !== 'METRICS') delete out['query.metric_point_type'];
  const map = (key: string, fix: (row: Obj) => void): void => {
    const list = rows(out[key]);
    if (list === null) return;
    out[key] = list.map((row) => {
      const next = { ...row };
      fix(next);
      return next;
    });
  };
  const dropKey = (row: Obj): void => {
    if (!COMPLEX.includes(String(row['column'] ?? ''))) delete row['attribute_key'];
  };
  map('query.columns', dropKey);
  map('query.aggregated_columns', (row) => {
    const fn = row['function'] ?? 'COUNT';
    if (fn === 'COUNT') delete row['column'];
    if (fn !== 'PERCENTILE') delete row['parameters'];
  });
  map('query.filter.conditions', (row) => {
    dropKey(row);
    const operator = row['operator'] ?? 'EQUAL';
    if (operator === 'EXISTS') delete row['value'];
    else if (row['value'] === undefined) row['value'] = '';
  });
  return out;
}

/** Тип перестал быть telemetry – блок `query` удаляется целиком, а не по полям. */
export function telemetryOps(ops: EditOp[], original: Values, current: Values): EditOp[] {
  if (original['type'] !== 'TELEMETRY_QUERY' || current['type'] === 'TELEMETRY_QUERY') return ops;
  return [...ops.filter((op) => op.path[0] !== 'query'), { kind: 'remove', path: ['query'] }];
}
