/**
 * Юнит-тесты каскадного удаления (`core/delete`).
 * Критерий карточки: после любого удаления файл проходит эталон
 * (схема V1 – `validateDocumentCore`) и не содержит висячих ссылок
 * (повторный семантический проход – ноль `reference-unresolved`, кроме
 * формул вычисляемых айтемов), а все замены – один `WorkspaceEdit`
 * (один вызов `applyEdits`, без `skipped`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/core/edit';
import { planDeletion } from '../../src/core/delete';
import { analyzeSemantics } from '../../src/core/semantic';
import { validateDocumentCore } from '../../src/extension/diagnostics';
import { buildModel } from '../../src/core/model/model';
import type { EditResult } from '../../src/contracts/edit';
import type { DeletePlan } from '../../src/contracts/delete';

const SCHEMAS = join(process.cwd(), 'schemas');
const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');

/** Валидный UUIDv4 (как в rename.test.ts). */
function v4(i: number): string {
  return '0'.repeat(12) + '4' + '000' + '8' + 'abcdef00000' + i.toString(16).padStart(4, '0');
}

function unresolved(text: string, version: string): string[] {
  return analyzeSemantics(text, version)
    .diagnostics.filter((d) => d.code === 'reference-unresolved')
    .map((d) => d.message);
}

function schemaErrors(text: string): string[] {
  return validateDocumentCore(text, SCHEMAS)
    .diagnostics.filter((d) => d.severity === 'error')
    .map((d) => `${d.path}: ${d.message}`);
}

interface Applied {
  plan: DeletePlan;
  result: EditResult;
  text: string;
}

/** Полный поток: план → ops → applyEdits (один WorkspaceEdit). */
function planAndApply(yaml: string, version: string, nodeId: string): Applied {
  const plan = planDeletion(yaml, version, { nodeId });
  const result = applyEdits(yaml, plan.ops, { version, schemasDir: SCHEMAS });
  return { plan, result, text: result.text };
}

/** План + применение + эталон + отсутствие висячих ссылок. */
function expectClean(yaml: string, version: string, nodeId: string): Applied {
  const applied = planAndApply(yaml, version, nodeId);
  expect(applied.result.skipped, JSON.stringify(applied.result.skipped)).toEqual([]);
  expect(schemaErrors(applied.text), applied.text).toEqual([]);
  return applied;
}

/**
 * Шаблон 8.2 со всеми видами ссылок на айтем `used.item`: вложенный триггер,
 * зависимый айтем (`master_item`), формула, корневой триггер, граф с двумя
 * элементами, дашборд, экран (5.0 – отдельная фикстура).
 */
const ITEM_FIXTURE = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - uuid: ${v4(4)}
          name: 'Used'
          key: used.item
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
      dashboards:
        - uuid: ${v4(13)}
          name: 'Dash'
          pages:
            - name: 'P'
              widgets:
                - type: ITEM
                  name: 'W'
                  x: '0'
                  y: '0'
                  width: '1'
                  height: '2'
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
        - item:
            host: 'T'
            key: used.item
        - item:
            host: 'T'
            key: master.item
  triggers:
    - uuid: ${v4(20)}
      expression: 'last(/T/used.item)>0'
      name: 'Root trigger'
      priority: WARNING
`;

describe('planDeletion: айтем', () => {
  it('deletes dependents, root triggers; keeps graph with remaining items', () => {
    const { plan } = expectClean(ITEM_FIXTURE, '8.2', v4(4));
    const kinds = plan.deletions.map((d) => `${d.kind}:${d.name}`);
    expect(kinds).toContain('item:Used');
    expect(kinds).toContain('item:Dependent');
    expect(kinds).toContain('trigger:Root trigger');
    // вложенный триггер удаляется вместе с айтемом – отдельной записи нет
    expect(kinds.some((k) => k === 'trigger:Trigger A')).toBe(false);
    // граф с оставшимся элементом живёт, элемент снимается
    expect(kinds.some((k) => k.startsWith('graph'))).toBe(false);
    const mods = plan.modifications.map((m) => `${m.kind}:${m.name}`);
    expect(mods).toContain('graph_item:G');
    expect(mods).toContain('dashboard_field:Dash');
    // формула только перечисляется
    expect(plan.formulas.map((f) => f.name)).toEqual(['Calc']);
  });

  it('leaves no dangling references except computed formulas', () => {
    const { text } = expectClean(ITEM_FIXTURE, '8.2', v4(4));
    // формула вычисляемого айтема – единственная висячая ссылка (карточка:
    // только перечисляется, импорт не ломает)
    expect(unresolved(text, '8.2')).toEqual(['Cannot find item "used.item" on "T".']);
  });

  it('deletes a graph that loses all its items', () => {
    const yaml = ITEM_FIXTURE.replace(
      `        - item:
            host: 'T'
            key: master.item
`,
      '',
    );
    const { plan, text } = expectClean(yaml, '8.2', v4(4));
    expect(plan.deletions.map((d) => d.name)).toContain('G');
    // единственная висячая ссылка – формула вычисляемого айтема (исключение)
    expect(unresolved(text, '8.2')).toEqual(['Cannot find item "used.item" on "T".']);
  });

  it('removes ymin/ymax axis fields of a surviving graph', () => {
    const yaml = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - uuid: ${v4(4)}
          name: 'Used'
          key: used.item
        - uuid: ${v4(5)}
          name: 'Master'
          key: master.item
  graphs:
    - uuid: ${v4(10)}
      name: 'G'
      ymin_item_1:
        host: 'T'
        key: used.item
      graph_items:
        - item:
            host: 'T'
            key: master.item
`;
    const { plan, text } = expectClean(yaml, '8.2', v4(4));
    expect(plan.modifications.map((m) => m.kind)).toContain('graph_yaxis');
    expect(plan.deletions.map((d) => d.name)).not.toContain('G');
    expect(text).not.toContain('ymin_item_1');
    expect(unresolved(text, '8.2')).toEqual([]);
  });

  it('keeps the plan narrow for an object without external references', () => {
    // Dependent: на него никто не ссылается (master_item – исходящая ссылка)
    const { plan } = expectClean(ITEM_FIXTURE, '8.2', v4(6));
    expect(plan.deletions).toHaveLength(1);
    expect(plan.modifications).toEqual([]);
    expect(plan.formulas).toEqual([]);
  });

  it('reports notFound for an unknown node', () => {
    const plan = planDeletion(ITEM_FIXTURE, '8.2', { nodeId: 'no-such' });
    expect(plan.notFound).toBe(true);
    expect(plan.deletions).toEqual([]);
    expect(plan.ops).toEqual([]);
  });
});

describe('planDeletion: граф', () => {
  it('deletes dashboard fields referencing a deleted graph', () => {
    const yaml = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - uuid: ${v4(4)}
          name: 'Used'
          key: used.item
      dashboards:
        - uuid: ${v4(13)}
          name: 'Dash'
          pages:
            - name: 'P'
              widgets:
                - type: GRAPH
                  name: 'W'
                  x: '0'
                  y: '0'
                  width: '1'
                  height: '2'
                  fields:
                    - type: GRAPH
                      name: graphid
                      value:
                        host: 'T'
                        name: 'G'
  graphs:
    - uuid: ${v4(10)}
      name: 'G'
      graph_items:
        - item:
            host: 'T'
            key: used.item
`;
    const { plan, text } = expectClean(yaml, '8.2', v4(4));
    // граф без элементов удалён; поле виджета сGRAPH-ссылкой снято
    expect(plan.deletions.map((d) => d.name)).toContain('G');
    expect(plan.modifications.map((m) => m.kind)).toContain('dashboard_field');
    expect(text).not.toContain('graphid');
    expect(unresolved(text, '8.2')).toEqual([]);
  });
});

describe('planDeletion: граф', () => {
  it('does not touch dashboard fields of a same-named graph on another host', () => {
    // два корневых графа с именем 'G': на T и на U; удаляем айтем T –
    // поле виджета, ссылающееся на граф U, остаётся
    const yaml = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - uuid: ${v4(4)}
          name: 'Used'
          key: used.item
      dashboards:
        - uuid: ${v4(13)}
          name: 'Dash'
          pages:
            - name: 'P'
              widgets:
                - type: GRAPH
                  name: 'W'
                  x: '0'
                  y: '0'
                  width: '1'
                  height: '2'
                  fields:
                    - type: GRAPH
                      name: graphid
                      value:
                        host: 'U'
                        name: 'G'
  graphs:
    - uuid: ${v4(10)}
      name: 'G'
      graph_items:
        - item:
            host: 'T'
            key: used.item
    - uuid: ${v4(14)}
      name: 'G'
      graph_items:
        - item:
            host: 'U'
            key: u.item
`;
    const { plan } = planAndApply(yaml, '8.2', v4(4));
    // граф T удалён; изменений ссылок нет (поле виджета ссылается на граф U)
    expect(plan.deletions.map((d) => d.name)).toContain('G');
    expect(plan.modifications).toEqual([]);
  });
});

describe('planDeletion: LLD', () => {
  const LLD_FIXTURE = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - uuid: ${v4(30)}
          name: 'Dep on LLD'
          key: dep.lld
          type: DEPENDENT
          master_item:
            key: lld.key
      discovery_rules:
        - uuid: ${v4(31)}
          name: 'LLD'
          key: lld.key
          item_prototypes:
            - uuid: ${v4(32)}
              name: 'Proto'
              key: proto.key
              triggers:
                - uuid: ${v4(33)}
                  expression: 'last(/T/proto.key)>0'
                  name: 'Proto trigger'
                  priority: WARNING
          trigger_prototypes:
            - uuid: ${v4(34)}
              expression: 'last(/T/lld.key)>0'
              name: 'LLD trigger proto'
              priority: WARNING
          host_prototypes:
            - uuid: ${v4(35)}
              host: 'HP'
              name: 'HP'
              group_links:
                - group:
                    name: 'Templates/Test'
          graph_prototypes:
            - uuid: ${v4(36)}
              name: 'GP'
              graph_items:
                - item:
                    host: 'T'
                    key: proto.key
        - uuid: ${v4(38)}
          name: 'Nested LLD proto'
          key: nested.key
          parent_discovery_rule:
            key: lld.key
          item_prototypes:
            - uuid: ${v4(39)}
              name: 'Nested proto'
              key: nested.proto
`;

  it('deletes prototypes, nested LLD prototypes and dependents', () => {
    const { plan, text } = expectClean(LLD_FIXTURE, '8.2', v4(31));
    const names = plan.deletions.map((d) => d.name);
    expect(names).toContain('LLD');
    expect(names).toContain('Dep on LLD');
    expect(names).toContain('Nested LLD proto');
    expect(unresolved(text, '8.2')).toEqual([]);
  });

  it('deletes a dependent LLD whose master_item is the deleted item', () => {
    const yaml = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - uuid: ${v4(4)}
          name: 'Master'
          key: master.item
      discovery_rules:
        - uuid: ${v4(31)}
          name: 'Dep LLD'
          key: dep.lld
          type: DEPENDENT
          master_item:
            key: master.item
          item_prototypes:
            - uuid: ${v4(32)}
              name: 'Proto'
              key: proto.key
`;
    const { plan, text } = expectClean(yaml, '8.2', v4(4));
    expect(plan.deletions.map((d) => d.name)).toContain('Dep LLD');
    expect(text).not.toContain('proto.key');
    expect(unresolved(text, '8.2')).toEqual([]);
  });

  it('deletes nested discovery prototypes (T1 format)', () => {
    const yaml = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      discovery_rules:
        - uuid: ${v4(31)}
          name: 'LLD'
          key: lld.key
          discovery_prototypes:
            - uuid: ${v4(40)}
              name: 'Nested'
              key: nested.key
              item_prototypes:
                - uuid: ${v4(41)}
                  name: 'NP'
                  key: np.key
`;
    const { plan, text } = expectClean(yaml, '8.2', v4(31));
    // вложенный прототип структурно внутри правила – отдельной записи нет,
    // но его каскад обработан (внешние ссылки сняты)
    expect(plan.deletions.map((d) => d.name)).toEqual(['LLD']);
    expect(text).not.toContain('Nested');
    expect(unresolved(text, '8.2')).toEqual([]);
  });
});

describe('planDeletion: триггер', () => {
  const TRIG_FIXTURE = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - uuid: ${v4(4)}
          name: 'A'
          key: a.item
          triggers:
            - uuid: ${v4(5)}
              expression: 'last(/T/a.item)>0'
              name: 'Trigger A'
              priority: WARNING
        - uuid: ${v4(6)}
          name: 'B'
          key: b.item
          triggers:
            - uuid: ${v4(7)}
              expression: 'last(/T/b.item)>0'
              name: 'Trigger B'
              priority: WARNING
              dependencies:
                - name: 'Trigger A'
                  expression: 'last(/T/a.item)>0'
`;

  it('removes dependency entries of other triggers', () => {
    const { plan, text } = expectClean(TRIG_FIXTURE, '8.2', v4(5));
    expect(plan.deletions.map((d) => d.name)).toContain('Trigger A');
    expect(plan.modifications.map((m) => m.kind)).toContain('trigger_dependency');
    expect(text).not.toContain('Trigger A');
    // список зависимостей опустел – снят и ключ
    expect(text).not.toContain('dependencies:');
    expect(unresolved(text, '8.2')).toEqual([]);
  });

  it('keeps other dependency entries', () => {
    const yaml = TRIG_FIXTURE.replace(
      `              dependencies:
                - name: 'Trigger A'
                  expression: 'last(/T/a.item)>0'
`,
      `              dependencies:
                - name: 'Trigger A'
                  expression: 'last(/T/a.item)>0'
                - name: 'Trigger B'
                  expression: 'last(/T/b.item)>0'
`,
    );
    const { text } = expectClean(yaml, '8.2', v4(5));
    expect(text).toContain("name: 'Trigger B'");
    expect(unresolved(text, '8.2')).toEqual([]);
  });
});

describe('planDeletion: value map', () => {
  it('removes the valuemap tag from items (6.0+)', () => {
    const yaml = `zabbix_export:
  version: '8.2'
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
          name: 'I1'
          key: i1.item
          valuemap:
            name: 'VM'
        - uuid: ${v4(5)}
          name: 'I2'
          key: i2.item
          valuemap:
            name: 'VM'
`;
    const { plan, text } = expectClean(yaml, '8.2', v4(3));
    expect(plan.deletions.map((d) => d.name)).toEqual(['VM']);
    expect(plan.modifications.map((m) => m.kind)).toEqual(['valuemap', 'valuemap']);
    // айтемы остаются
    expect(text).toContain('i1.item');
    expect(text).toContain('i2.item');
    expect(text).not.toContain('valuemap:');
    expect(unresolved(text, '8.2')).toEqual([]);
  });

  it('removes the valuemap tag from items (5.0, global value_maps)', () => {
    const yaml = `zabbix_export:
  version: '5.0'
  groups:
    - name: 'Templates/Test'
  templates:
    - template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - name: 'I1'
          key: i1.item
          valuemap:
            name: 'VM'
  value_maps:
    - name: 'VM'
      mappings:
        - value: '1'
          newvalue: Up
`;
    // `core/semantic` не индексирует глобальные value_maps и группы 5.0 – известные пробелы;
    // сверяем «до/после»: предупреждений о valuemap после удаления нет
    const before = unresolved(yaml, '5.0');
    const { plan, text } = expectClean(yaml, '5.0', 'valuemap::VM');
    expect(plan.deletions.map((d) => d.name)).toEqual(['VM']);
    expect(plan.modifications.map((m) => m.kind)).toEqual(['valuemap']);
    expect(text).toContain('i1.item');
    const after = unresolved(text, '5.0');
    expect(after.filter((m) => m.includes('"VM"'))).toEqual([]);
    expect(after.length).toBeLessThanOrEqual(before.length);
  });
});

describe('planDeletion: шаблон', () => {
  const TPL_FIXTURE = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
      items:
        - uuid: ${v4(4)}
          name: 'Used'
          key: used.item
    - uuid: ${v4(50)}
      template: 'U'
      name: 'U'
      groups:
        - name: 'Templates/Test'
      templates:
        - name: 'T'
      items:
        - uuid: ${v4(51)}
          name: 'U item'
          key: u.item
  triggers:
    - uuid: ${v4(20)}
      expression: 'last(/T/used.item)>0'
      name: 'Root trigger'
      priority: WARNING
  graphs:
    - uuid: ${v4(60)}
      name: 'Root graph'
      graph_items:
        - item:
            host: 'T'
            key: used.item
`;

  it('deletes root triggers, graphs and linked-template references', () => {
    const { plan, text } = expectClean(TPL_FIXTURE, '8.2', v4(2));
    const names = plan.deletions.map((d) => d.name);
    expect(names).toContain('T');
    expect(names).toContain('Root trigger');
    expect(names).toContain('Root graph');
    expect(plan.modifications.map((m) => m.kind)).toContain('linked_template');
    // шаблон U остаётся, ссылка на T снята
    expect(text).toContain("template: 'U'");
    expect(text).not.toContain("name: 'T'");
    expect(unresolved(text, '8.2')).toEqual([]);
  });
});

describe('planDeletion: связанные шаблоны', () => {
  it('removes links from host prototypes and LLD overrides of other templates', () => {
    // шаблон U ссылается на T из host_prototypes и операций overrides LLD
    const yaml = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Test'
    - uuid: ${v4(50)}
      template: 'U'
      name: 'U'
      groups:
        - name: 'Templates/Test'
      discovery_rules:
        - uuid: ${v4(31)}
          name: 'LLD'
          key: lld.key
          host_prototypes:
            - uuid: ${v4(35)}
              host: 'HP'
              name: 'HP'
              templates:
                - name: 'T'
          overrides:
            - name: 'OV'
              step: '1'
              stop: STOP
              operations:
                - operationobject: HOST_PROTOTYPE
                  operator: LIKE
                  value: '{#NAME}'
                  templates:
                    - name: 'T'
`;
    const { plan, text } = expectClean(yaml, '8.2', v4(2));
    expect(plan.deletions.map((d) => d.name)).toContain('T');
    const links = plan.modifications.filter((m) => m.kind === 'linked_template');
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(text).toContain("template: 'U'");
    expect(unresolved(text, '8.2')).toEqual([]);
  });
});

describe('planDeletion: корпус', () => {
  it('deleting an item of os_linux 8.2 leaves no dangling references', () => {
    const file = join(CORPUS, '8.2', 'src', 'template_os_linux.yaml');
    const yaml = readFileSync(file, 'utf8');
    const version = '8.2';
    // первый айтем файла – ID из модели (UUID или тип:шаблон:имя)
    const model = buildModel(yaml, SCHEMAS);
    const itemNode = [...model.nodes.values()].find((n) => n.kind === 'item');
    expect(itemNode).toBeDefined();
    const { plan, text } = expectClean(yaml, version, itemNode!.id);
    expect(plan.deletions.length).toBeGreaterThanOrEqual(1);
    expect(unresolved(text, version)).toEqual([]);
  });
});
