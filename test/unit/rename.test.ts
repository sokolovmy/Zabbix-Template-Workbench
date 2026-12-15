/**
 * F3: юнит-тесты обновления ссылок при переименовании (`core/rename`).
 * Критерий карточки: на фикстурах с graphs, dashboards и screens после
 * переименования нет висячих ссылок (повторный семантический проход – ноль
 * `reference-unresolved`), а в выражениях меняется только нужная часть.
 * Синтетические шаблоны (официальные корпуса – в `semantic-corpus.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/core/edit';
import { planReferenceUpdates } from '../../src/core/rename';
import { analyzeSemantics } from '../../src/core/semantic';
import type { EditPath, EditReplacement } from '../../docs/contracts/edit';
import type { RenameChange, RenamePlan } from '../../docs/contracts/rename';
import type { RefRange } from '../../docs/contracts/refs';

/**
 * Валидный UUIDv4: 32 hex, символ 12 – «4» (версия), символ 16 – «8» (вариант).
 * Буквы в hex – чтобы YAML не типизировал значение как число.
 */
function v4(i: number): string {
  return '0'.repeat(12) + '4' + '000' + '8' + 'abcdef00000' + i.toString(16).padStart(4, '0');
}

/** Замены в исходный текст (с конца, чтобы диапазоны не съезжали). */
function applyReplacements(
  text: string,
  reps: Array<{ range: RefRange; newText: string }>,
): string {
  let out = text;
  for (const r of [...reps].sort((a, b) => b.range.start - a.range.start)) {
    out = out.slice(0, r.range.start) + r.newText + out.slice(r.range.end);
  }
  return out;
}

function unresolved(text: string, version: string): string[] {
  return analyzeSemantics(text, version)
    .diagnostics.filter((d) => d.code === 'reference-unresolved')
    .map((d) => d.message);
}

/**
 * Полный поток «Применить»: правка поля объекта (`applyEdits`) + план ссылок
 * с занятыми диапазонами правок + все замены в текст.
 */
function applyRename(
  yaml: string,
  version: string,
  editPath: EditPath,
  field: string,
  newValue: string,
  changes: RenameChange[],
): { text: string; plan: RenamePlan; replacements: EditReplacement[] } {
  const result = applyEdits(yaml, [{ kind: 'set', path: [...editPath, field], value: newValue }], {
    version,
  });
  expect(result.skipped, JSON.stringify(result.skipped)).toEqual([]);
  const plan = planReferenceUpdates(yaml, version, changes, {
    occupied: result.replacements.map((r) => r.range),
  });
  const text = applyReplacements(yaml, [...result.replacements, ...plan.updates]);
  return { text, plan, replacements: result.replacements };
}

const TPL: EditPath = ['zabbix_export', 'templates', 0];

/**
 * Шаблон 8.0 со всеми видами ссылок: группа, valuemap, master_item, выражения
 * и формулы (в т.ч. пустой хост), зависимость триггеров, graph, dashboard.
 * До переименования – ноль диагностик (всё разрешается в файле).
 */
const FULL = `zabbix_export:
  version: '8.0'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      valuemaps:
        - uuid: ${v4(3)}
          name: 'VM'
          mappings:
            - value: '1'
              newvalue: Up
      items:
        - uuid: ${v4(4)}
          name: 'Used'
          key: used.item
          valuemap:
            name: 'VM'
          triggers:
            - uuid: ${v4(7)}
              expression: 'last(/T/used.item)>0'
              name: 'Trigger A'
              priority: WARNING
        - uuid: ${v4(5)}
          name: 'Master'
          key: master.item
        - uuid: ${v4(6)}
          name: 'Dependent'
          key: dep.item
          type: DEPENDENT
          master_item:
            key: used.item
        - uuid: ${v4(9)}
          name: 'Calc'
          key: calc.item
          type: CALCULATED
          params: 'last(/T/used.item)*2'
        - uuid: ${v4(18)}
          name: 'Calc2'
          key: calc2.item
          type: CALCULATED
          params: 'last(//master.item)*2'
        - uuid: ${v4(14)}
          name: 'Other'
          key: other.item
          triggers:
            - uuid: ${v4(15)}
              expression: 'last(/T/other.item)>0'
              name: 'Trigger C'
              priority: WARNING
        - uuid: ${v4(16)}
          name: 'User'
          key: user.item
          triggers:
            - uuid: ${v4(17)}
              expression: 'last(/T/user.item)>0'
              name: 'Trigger D'
              priority: WARNING
              dependencies:
                - name: 'Trigger C'
                  expression: 'last(/T/other.item)>0'
      dashboards:
        - uuid: ${v4(13)}
          name: 'Dash'
          pages:
            - name: Page
              widgets:
                - type: ITEM
                  x: '0'
                  y: '0'
                  width: '12'
                  height: '3'
                  fields:
                    - type: ITEM
                      name: itemid
                      value:
                        host: 'T'
                        key: used.item
  graphs:
    - uuid: ${v4(10)}
      name: 'G'
      graph_items:
        - sortorder: '1'
          color: 009600
          item:
            host: 'T'
            key: used.item
`;

describe('переименование ключа айтема', () => {
  const change: RenameChange = {
    kind: 'item_key',
    host: 'T',
    oldValue: 'used.item',
    newValue: 'used.item2',
  };

  it('фикстура до переименования – ноль висячих ссылок', () => {
    expect(unresolved(FULL, '8.0')).toEqual([]);
  });

  it('обновлены все ссылки: выражение, формула, master_item, graph, dashboard', () => {
    const { plan } = applyRename(FULL, '8.0', [...TPL, 'items', 0], 'key', 'used.item2', [change]);
    expect(plan.updates).toHaveLength(5);
    expect(plan.updates.map((u) => u.refKind).sort()).toEqual([
      'dashboard_item',
      'expression_item',
      'formula_item',
      'graph_item',
      'master_item',
    ]);
    // замены не пересекаются и отсортированы по start
    for (let i = 1; i < plan.updates.length; i++) {
      expect(plan.updates[i].range.start).toBeGreaterThanOrEqual(plan.updates[i - 1].range.end);
    }
  });

  it('в выражении меняется только ключ: функция, хост и период целы', () => {
    const { text } = applyRename(FULL, '8.0', [...TPL, 'items', 0], 'key', 'used.item2', [change]);
    expect(text).toContain("expression: 'last(/T/used.item2)>0'");
    expect(text).toContain("params: 'last(/T/used.item2)*2'");
    expect(text).toContain('key: used.item2');
    expect(/used\.item(?!2)/.test(text)).toBe(false);
  });

  it('после переименования – нет висячих ссылок', () => {
    const { text } = applyRename(FULL, '8.0', [...TPL, 'items', 0], 'key', 'used.item2', [change]);
    expect(unresolved(text, '8.0')).toEqual([]);
  });

  it('зависимость триггеров не тронута (ссылается на другой айтем)', () => {
    const { plan } = applyRename(FULL, '8.0', [...TPL, 'items', 0], 'key', 'used.item2', [change]);
    expect(plan.updates.some((u) => u.refKind === 'trigger_dependency')).toBe(false);
  });

  it('формула с пустым хостом (//key): заменён только ключ, `//` цел', () => {
    const masterChange: RenameChange = {
      kind: 'item_key',
      host: 'T',
      oldValue: 'master.item',
      newValue: 'master.item2',
    };
    const { plan, text } = applyRename(FULL, '8.0', [...TPL, 'items', 1], 'key', 'master.item2', [
      masterChange,
    ]);
    // calc2 ссылается на master.item через пустой хост; master_item-ссылка
    // указывает на used.item и не затрагивается
    expect(plan.updates.map((u) => u.refKind)).toEqual(['formula_item']);
    expect(text).toContain("params: 'last(//master.item2)*2'");
    expect(unresolved(text, '8.0')).toEqual([]);
  });

  it('старый синтаксис (5.0): {T:key.func()} – заменён только ключ', () => {
    const yaml = `zabbix_export:
  version: '5.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Item'
          key: old.item
          triggers:
            - uuid: ${v4(7)}
              expression: '{T:old.item.last()}>0'
              name: 'Trigger A'
              priority: WARNING
`;
    const { plan, text } = applyRename(yaml, '5.0', [...TPL, 'items', 0], 'key', 'old.item2', [
      { kind: 'item_key', host: 'T', oldValue: 'old.item', newValue: 'old.item2' },
    ]);
    expect(plan.updates).toHaveLength(1);
    expect(text).toContain("expression: '{T:old.item2.last()}>0'");
    expect(unresolved(text, '5.0')).toEqual([]);
  });

  it('ключ правила LLD: parent_discovery_rule обновлён', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      discovery_rules:
        - uuid: ${v4(10)}
          name: 'Parent rule'
          key: parent.rule
          type: ZABBIX_ACTIVE
        - uuid: ${v4(11)}
          name: 'Child rule'
          key: child.rule
          type: ZABBIX_ACTIVE
          parent_discovery_rule:
            key: parent.rule
`;
    const { plan, text } = applyRename(
      yaml,
      '8.0',
      [...TPL, 'discovery_rules', 0],
      'key',
      'parent.rule2',
      [{ kind: 'item_key', host: 'T', oldValue: 'parent.rule', newValue: 'parent.rule2' }],
    );
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].refKind).toBe('parent_discovery_rule');
    expect(text).toContain('key: parent.rule2');
    expect(unresolved(text, '8.0')).toEqual([]);
  });

  it('экран (5.0): screen_item и graph_item обновлены', () => {
    const yaml = `zabbix_export:
  version: '5.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Screen item'
          key: screen.item
      screens:
        - name: 'Test screen'
          hsize: '1'
          vsize: '1'
          screen_items:
            - resourcetype: '0'
              resource:
                host: 'T'
                name: 'G'
            - resourcetype: '1'
              resource:
                host: 'T'
                key: screen.item
  graphs:
    - uuid: ${v4(10)}
      name: 'G'
      graph_items:
        - sortorder: '1'
          color: 009600
          item:
            host: 'T'
            key: screen.item
`;
    const { plan, text } = applyRename(yaml, '5.0', [...TPL, 'items', 0], 'key', 'screen.item2', [
      { kind: 'item_key', host: 'T', oldValue: 'screen.item', newValue: 'screen.item2' },
    ]);
    expect(plan.updates.map((u) => u.refKind).sort()).toEqual(['graph_item', 'screen_item']);
    expect(unresolved(text, '5.0')).toEqual([]);
  });
});

describe('переименование шаблона', () => {
  const change: RenameChange = { kind: 'template_name', oldValue: 'T', newValue: 'T2' };

  it('обновлены хосты: выражения, копия в зависимости, формула, graph, dashboard', () => {
    const { plan, text } = applyRename(FULL, '8.0', TPL, 'template', 'T2', [change]);
    // выражения триггеров A/C/D + копия expression в зависимости D + формула
    // calc + graph_item + dashboard_item; пустой хост формулы calc2 и
    // master_item (неявный хост) не меняются
    expect(plan.updates).toHaveLength(7);
    expect(plan.updates.map((u) => u.refKind).sort()).toEqual([
      'dashboard_item',
      'expression_item',
      'expression_item',
      'expression_item',
      'expression_item',
      'formula_item',
      'graph_item',
    ]);
    expect(text).toContain("expression: 'last(/T2/used.item)>0'");
    expect(text).toContain("params: 'last(/T2/used.item)*2'");
    expect(text).toContain("expression: 'last(/T2/other.item)>0'");
    expect(text).toContain("params: 'last(//master.item)*2'");
  });

  it('после переименования – нет висячих ссылок', () => {
    const { text } = applyRename(FULL, '8.0', TPL, 'template', 'T2', [change]);
    expect(unresolved(text, '8.0')).toEqual([]);
  });
});

describe('переименование имени объекта', () => {
  it('триггер: имя в зависимости обновлено', () => {
    const { plan, text } = applyRename(
      FULL,
      '8.0',
      [...TPL, 'items', 5, 'triggers', 0],
      'name',
      'Trigger C2',
      [{ kind: 'trigger_name', oldValue: 'Trigger C', newValue: 'Trigger C2' }],
    );
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].refKind).toBe('trigger_dependency');
    expect(text).toContain("name: 'Trigger C2'");
    expect(unresolved(text, '8.0')).toEqual([]);
  });

  it('valuemap: ссылка айтема обновлена', () => {
    const { plan, text } = applyRename(FULL, '8.0', [...TPL, 'valuemaps', 0], 'name', 'VM2', [
      { kind: 'valuemap_name', host: 'T', oldValue: 'VM', newValue: 'VM2' },
    ]);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].refKind).toBe('valuemap');
    expect(text).toContain("name: 'VM2'");
    expect(unresolved(text, '8.0')).toEqual([]);
  });

  it('граф: screen_item (5.0) и dashboard_graph обновлены', () => {
    const yaml = `zabbix_export:
  version: '5.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Item'
          key: screen.item
      screens:
        - name: 'Test screen'
          hsize: '1'
          vsize: '1'
          screen_items:
            - resourcetype: '0'
              resource:
                host: 'T'
                name: 'G'
  graphs:
    - uuid: ${v4(10)}
      name: 'G'
      graph_items:
        - sortorder: '1'
          color: 009600
          item:
            host: 'T'
            key: screen.item
`;
    const { plan, text } = applyRename(yaml, '5.0', ['zabbix_export', 'graphs', 0], 'name', 'G2', [
      { kind: 'graph_name', host: 'T', oldValue: 'G', newValue: 'G2' },
    ]);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].refKind).toBe('screen_item');
    expect(text).toContain("name: 'G2'");
    expect(unresolved(text, '5.0')).toEqual([]);
  });

  it('группа: ссылка шаблона обновлена', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
`;
    const { plan, text } = applyRename(
      yaml,
      '8.0',
      ['zabbix_export', 'template_groups', 0],
      'name',
      'Templates/Test2',
      [
        {
          kind: 'group_name',
          group: 'template_group',
          oldValue: 'Templates/Test',
          newValue: 'Templates/Test2',
        },
      ],
    );
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].refKind).toBe('template_group');
    expect(unresolved(text, '8.0')).toEqual([]);
  });

  it('хост: dashboard_host обновлён', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  hosts:
    - uuid: ${v4(20)}
      host: 'H'
      name: 'H'
      dashboards:
        - uuid: ${v4(21)}
          name: 'Dash'
          pages:
            - name: Page
              widgets:
                - type: HOST
                  x: '0'
                  y: '0'
                  width: '12'
                  height: '3'
                  fields:
                    - type: HOST
                      name: hostid
                      value:
                        host: 'H'
`;
    const { plan, text } = applyRename(yaml, '8.0', ['zabbix_export', 'hosts', 0], 'host', 'H2', [
      { kind: 'host_name', oldValue: 'H', newValue: 'H2' },
    ]);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].refKind).toBe('dashboard_host');
    expect(unresolved(text, '8.0')).toEqual([]);
  });
});

describe('пропуски и конфликты', () => {
  const change: RenameChange = {
    kind: 'item_key',
    host: 'T',
    oldValue: 'used.item',
    newValue: 'used.item2',
  };

  it('старое значение равно новому – замен нет', () => {
    const plan = planReferenceUpdates(FULL, '8.0', [
      { kind: 'item_key', host: 'T', oldValue: 'used.item', newValue: 'used.item' },
    ]);
    expect(plan.updates).toEqual([]);
    expect(plan.skipped).toEqual([]);
  });

  it('айтем другого хоста – не обновлён', () => {
    const plan = planReferenceUpdates(FULL, '8.0', [
      { kind: 'item_key', host: 'Other', oldValue: 'used.item', newValue: 'used.item2' },
    ]);
    expect(plan.updates).toEqual([]);
  });

  it('диапазон занят правкой поля – skipped: conflict', () => {
    const index = analyzeSemantics(FULL, '8.0').index;
    const mi = index.references.find((r) => r.kind === 'master_item')!;
    const plan = planReferenceUpdates(FULL, '8.0', [change], { occupied: [mi.range] });
    expect(plan.updates).toHaveLength(4);
    expect(plan.skipped).toEqual([{ range: mi.range, refKind: 'master_item', reason: 'conflict' }]);
  });
});
