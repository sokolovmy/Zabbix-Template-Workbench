import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { applyEdits } from '../../src/core/edit';
import { buildValues, diffToOps, locateObjects } from '../../src/core/form/locate';
import { layoutForKind } from '../../src/core/form/layouts';
import { addRow, removeRow, setCell } from '../../src/core/form/tableEdit';
import type { FormValue } from '../../src/contracts/view';
import { changeStepType, setStepParam } from '../../src/core/forms/preprocessing';

const schemasDir = path.resolve(__dirname, '../../schemas');

const yaml = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: 7df96b18c230490a9a0a9e2307226338
      name: Templates
  templates:
    - uuid: 0123456789ab4def8123456789abcdef
      template: T
      name: T
      groups:
        - name: Templates
      tags:
        - tag: keep
          value: '1'
        - tag: drop
      macros:
        - macro: '{$A}'
          value: x
`;

function run(mutate: (v: Record<string, FormValue>) => Record<string, FormValue>): string {
  const located = locateObjects(yaml).find((o) => o.kind === 'template')!;
  const layout = layoutForKind('template')!;
  const original = buildValues(layout, located.value);
  const current = mutate({ ...original });
  const ops = diffToOps(original, current).map((op) => ({
    ...op,
    path: [...located.editPath, ...op.path],
  }));
  return applyEdits(yaml, ops as never, { schemasDir, version: '8.2' }).text;
}

describe('правка таблиц → текст YAML', () => {
  it('смена типа макроса пишет type', () => {
    const loc = { top: 'macros', steps: [] };
    const text = run((v) => ({ ...v, macros: setCell(v, loc, 0, 'type', 'SECRET_TEXT') }));
    expect(text).toMatch(/macro: '\{\$A\}'/);
    expect(text).toContain('type: SECRET_TEXT');
    expect(text).toContain('value: x');
  });

  it('Add и Remove тегов', () => {
    const loc = { top: 'tags', steps: [] };
    const added = run((v) => ({ ...v, tags: addRow(v, loc, { tag: '' }) }));
    expect(added.match(/- tag:/g)).toHaveLength(3);
    const removed = run((v) => ({ ...v, tags: removeRow(v, loc, 1) }));
    expect(removed).toContain('tag: keep');
    expect(removed).not.toContain('tag: drop');
  });

  it('очистка необязательного value убирает ключ, обязательный tag остаётся', () => {
    const loc = { top: 'tags', steps: [] };
    const text = run((v) => ({ ...v, tags: setCell(v, loc, 0, 'value', '') }));
    expect(text).toContain('tag: keep');
    expect(text).not.toMatch(/value: '1'/);
  });
});

describe('шаги препроцессинга → текст YAML', () => {
  const itemYaml = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: 7df96b18c230490a9a0a9e2307226338
      name: Templates
  templates:
    - uuid: 0123456789ab4def8123456789abcdef
      template: T
      name: T
      groups:
        - name: Templates
      items:
        - uuid: 11111111111141118111111111111111
          name: I
          key: i.key
          preprocessing:
            - type: REGEX
              parameters:
                - a
                - b
`;
  const runItem = (
    mutate: (rec: Record<string, FormValue>) => Record<string, FormValue>,
  ): string => {
    const located = locateObjects(itemYaml).find((o) => o.kind === 'item')!;
    const layout = layoutForKind('item')!;
    const original = buildValues(layout, located.value);
    const steps = (original.preprocessing as Record<string, FormValue>[]).map((r) => ({ ...r }));
    steps[0] = mutate(steps[0]!);
    const ops = diffToOps(original, { ...original, preprocessing: steps }).map((op) => ({
      ...op,
      path: [...located.editPath, ...op.path],
    }));
    return applyEdits(itemYaml, ops as never, { schemasDir, version: '8.2' }).text;
  };

  it('правка параметра остаётся списком', () => {
    const text = runItem((r) => setStepParam(r, 1, 'out') as Record<string, FormValue>);
    expect(text).toMatch(/parameters:\s*\n\s*- a\s*\n\s*- out/);
  });

  it('смена на тип без параметров убирает parameters', () => {
    const text = runItem((r) => changeStepType(r, 'SIMPLE_CHANGE') as Record<string, FormValue>);
    expect(text).toContain('type: SIMPLE_CHANGE');
    expect(text).not.toMatch(/parameters:/);
  });
});
