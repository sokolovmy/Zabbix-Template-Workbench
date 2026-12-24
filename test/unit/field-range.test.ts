import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createMissingParents,
  diffToOps,
  fieldRange,
  locateObjects,
} from '../../src/core/form/locate';
import { applyEdits } from '../../src/core/edit';
import { normalizeOverrides, normalizeObjectFilters } from '../../src/core/forms/overrides';
import { validateDocumentCore } from '../../src/extension/diagnostics';

const files = [
  'test/fixtures/corpus/8.0/src/template_os_linux.yaml',
  'test/fixtures/json/template_os_linux_6.0.json',
  'test/fixtures/xml/confsync_tmpl.xml',
];

describe.each(files)('%s', (file) => {
  const text = readFileSync(file, 'utf8');
  const rule = locateObjects(text).find((o) => (o.value as any)?.overrides)!;
  const overrides = (rule.value as any).overrides;

  it('путь поля формы указывает на значение в тексте', () => {
    const found = fieldRange(text, rule.nodeId, 'overrides.0.name')!;
    expect(found.exact).toBe(true);
    expect(text.slice(found.start, found.end)).toContain(overrides[0].name);
    expect(fieldRange(text, rule.nodeId, 'overrides.0.stop')!.exact).toBe(false);
  });

  it('добавленный override с условием проходит валидацию', () => {
    const version = text.match(/version\W+(\d\.\d)/)![1]!;
    const added = { name: 'new', filter: { conditions: [{ macro: '{#X}', value: '1' }] } };
    const value = normalizeOverrides([...overrides, added], version);
    const path = [...rule.editPath, 'overrides'];
    const result = applyEdits(text, [{ kind: 'set', path, value }], {
      schemasDir: 'schemas',
      version,
    });
    const errors = (source: string): string[] =>
      validateDocumentCore(source, 'schemas').diagnostics.map((d) => d.message);
    expect(result.skipped).toEqual([]);
    expect(result.text).not.toBe(text);
    expect(errors(result.text)).toEqual(errors(text));
  });
});

describe.each(['6.0', '8.0'])('фильтр правила обнаружения, Zabbix %s', (version) => {
  const text = `zabbix_export:
  version: '${version}'
  templates:
    - uuid: 7df96b18c230490a9a0a9e2307226338
      template: T
      name: T
      groups:
        - name: Templates
      discovery_rules:
        - uuid: 1ab45c2e230490a9a0a9e230722633aa
          name: R
          key: r
`;
  const conditions = [{ macro: '{#A}', value: 'x' }];
  const apply = (source: string, next: Record<string, any>): string => {
    const rule = locateObjects(source).find((o) => o.kind === 'lld')!;
    const filter = (rule.value as any).filter ?? {};
    const original: Record<string, any> = {};
    for (const [key, value] of Object.entries(filter)) original[`filter.${key}`] = value;
    const current = normalizeObjectFilters(original, { ...original, ...next }, version);
    const ops = createMissingParents(diffToOps(original, current), rule.value).map((op) => ({
      ...op,
      path: [...rule.editPath, ...op.path],
    }));
    return applyEdits(source, ops, { schemasDir: 'schemas', version }).text;
  };
  const errors = (source: string): string[] =>
    validateDocumentCore(source, 'schemas').diagnostics.map((d) => d.message);

  it('новое условие и смена типа расчёта не ломают файл', () => {
    const added = apply(text, { 'filter.conditions': conditions });
    expect(errors(added)).toEqual([]);
    const formula = apply(added, { 'filter.evaltype': 'FORMULA', 'filter.formula': 'A' });
    expect(formula).toContain('formulaid: A');
    expect(errors(formula)).toEqual([]);
    const back = apply(formula, { 'filter.evaltype': 'AND' });
    expect(back.includes('formulaid')).toBe(version === '6.0');
    expect(errors(back)).toEqual([]);
  });
});

describe('первое условие фильтра в XML и JSON', () => {
  const rule = { uuid: '1ab45c2e230490a9a0a9e230722633aa', name: 'R', key: 'r' };
  const json = JSON.stringify(
    { zabbix_export: { version: '6.0', templates: [{ template: 'T', discovery_rules: [rule] }] } },
    null,
    4,
  );
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<zabbix_export>
    <version>6.0</version>
    <templates>
        <template>
            <template>T</template>
            <discovery_rules>
                <discovery_rule>
                    <name>R</name>
                    <key>r</key>
                </discovery_rule>
            </discovery_rules>
        </template>
    </templates>
</zabbix_export>
`;

  it.each([json, xml])('записывается в файл', (text) => {
    const found = locateObjects(text).find((o) => o.kind === 'lld')!;
    const ops = createMissingParents(
      [{ kind: 'set', path: ['filter', 'conditions'], value: [{ macro: '{#A}', formulaid: 'A' }] }],
      found.value,
    ).map((op) => ({ ...op, path: [...found.editPath, ...op.path] }));
    const result = applyEdits(text, ops, { schemasDir: 'schemas', version: '6.0' });
    expect(result.skipped).toEqual([]);
    const after = locateObjects(result.text).find((o) => o.kind === 'lld')!;
    expect((after.value as any).filter.conditions).toEqual([{ macro: '{#A}', formulaid: 'A' }]);
  });
});

describe('фильтр Telemetry query', () => {
  it('получает метки при формуле и теряет их без неё', () => {
    const conditions = [{ column: 'a' }, { column: 'b' }];
    const formula = normalizeObjectFilters(
      {},
      { 'query.filter.evaltype': 'FORMULA', 'query.filter.conditions': conditions },
      '8.0',
    );
    expect(formula['query.filter.conditions']).toEqual([
      { column: 'a', formulaid: 'A' },
      { column: 'b', formulaid: 'B' },
    ]);
    const plain = normalizeObjectFilters(
      formula,
      { ...formula, 'query.filter.evaltype': 'OR' },
      '8.0',
    );
    expect(plain['query.filter.conditions']).toEqual(conditions);
  });
});
