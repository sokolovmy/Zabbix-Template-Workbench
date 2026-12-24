import { describe, expect, it } from 'vitest';
import { createMissingParents, diffToOps, locateObjects } from '../../src/core/form/locate';
import { applyEdits } from '../../src/core/edit';
import { normalizeObjectFilters } from '../../src/core/forms/overrides';
import {
  normalizeTelemetry,
  telemetryColumns,
  telemetryOps,
  telemetryOperators,
} from '../../src/core/forms/telemetry';
import { validateDocumentCore } from '../../src/extension/diagnostics';

type Values = Record<string, any>;

const text = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: 7df96b18c230490a9a0a9e2307226338
      template: T
      name: T
      groups:
        - name: Templates
      items:
        - uuid: 1ab45c2e230490a9a0a9e230722633aa
          name: I
          key: i
`;

/** Тот же путь, что «Применить» в форме. */
function apply(source: string, original: Values, next: Values): string {
  const item = locateObjects(source).find((o) => o.kind === 'item')!;
  const current = normalizeTelemetry(original, normalizeObjectFilters(original, next, '8.0'));
  const ops = createMissingParents(
    telemetryOps(diffToOps(original, current), original, current),
    item.value,
  ).map((op) => ({ ...op, path: [...item.editPath, ...op.path] }));
  const result = applyEdits(source, ops, { schemasDir: 'schemas', version: '8.0' });
  expect(result.skipped).toEqual([]);
  return result.text;
}
const errors = (source: string): string[] =>
  validateDocumentCore(source, 'schemas').diagnostics.map((d) => d.message);

const cases = [
  ['TRACES', undefined],
  ['LOGS', undefined],
  ['METRICS', 'SUM'],
  ['METRICS', 'GAUGE'],
  ['METRICS', 'HISTOGRAM'],
  ['METRICS', 'EXPONENTIAL_HISTOGRAM'],
] as const;

describe.each(cases)('telemetry %s %s', (signal, metric) => {
  it('каждая колонка, функция и оператор дают валидный файл', () => {
    const names = (s: 'columns' | 'aggregated' | 'conditions'): string[] =>
      telemetryColumns(s, signal, metric ?? 'SUM');
    const values: Values = {
      'type': 'TELEMETRY_QUERY',
      'query.signal_type': signal,
      ...(metric ? { 'query.metric_point_type': metric } : {}),
      'query.columns': names('columns').map((column) => ({ column, attribute_key: 'k' })),
      'query.aggregated_columns': [
        { alias: 'n', column: 'x' },
        { function: 'PERCENTILE', column: names('aggregated')[0], parameters: ['95'], alias: 'p' },
        ...names('aggregated').map((column) => ({ function: 'MAX', column, alias: column })),
      ],
      'query.filter.evaltype': 'FORMULA',
      'query.filter.formula': 'A',
      'query.filter.conditions': names('conditions').flatMap((column) =>
        telemetryOperators(column).map((o) => ({
          column,
          attribute_key: 'k',
          operator: o.value,
          value: '1',
        })),
      ),
    };
    const result = apply(text, {}, values);
    expect(result).toContain('signal_type');
    expect(errors(result)).toEqual([]);
  });
});

describe('смена типа айтема', () => {
  it('убирает блок query целиком', () => {
    const original: Values = {
      'type': 'TELEMETRY_QUERY',
      'query.aggregated_columns': [{ alias: 'n' }],
      'time_shift': '1m',
    };
    const added = apply(text, {}, original);
    const back = apply(added, original, { ...original, type: 'TRAP' });
    expect(back).not.toMatch(/query|time_shift/);
    expect(errors(back)).toEqual([]);
  });
});
