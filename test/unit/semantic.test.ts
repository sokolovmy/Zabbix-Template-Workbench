/**
 * S2: юнит-тесты семантического прохода `core/semantic` – индекс ссылок,
 * разрешение в пределах файла, формат и уникальность UUID. Синтетические
 * шаблоны (корпус 6.0+ покрыт в `semantic-corpus.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { parseYaml } from '../../src/core/parse/yaml';
import { analyzeSemantics, buildReferenceIndex } from '../../src/core/semantic';
import type { Reference } from '../../docs/contracts/refs';
import type { Diagnostic } from '../../docs/contracts/diagnostics';

/**
 * Валидный UUIDv4: 32 hex, символ 12 – «4» (версия), символ 16 – «8» (вариант).
 * Буквы в hex – чтобы YAML не типизировал значение как число (как настоящие
 * UUID, содержащие a-f).
 */
function v4(i: number): string {
  return '0'.repeat(12) + '4' + '000' + '8' + 'abcdef00000' + i.toString(16).padStart(4, '0');
}

function analyze(
  yaml: string,
  version = '8.0',
): { result: ReturnType<typeof analyzeSemantics>; yaml: string } {
  const { errors } = parseYaml(yaml);
  expect(errors).toEqual([]);
  return { result: analyzeSemantics(yaml, version), yaml };
}

function refs(result: ReturnType<typeof analyzeSemantics>, kind: Reference['kind']): Reference[] {
  return result.index.references.filter((r) => r.kind === kind);
}

function unresolved(result: ReturnType<typeof analyzeSemantics>): Diagnostic[] {
  return result.diagnostics.filter((d) => d.code === 'reference-unresolved');
}

/** Шаблон с группой, valuemap и айтемом – всё разрешается. */
const BASE = `zabbix_export:
  version: '8.0'
  template_groups:
    - uuid: ${v4(1)}
      name: 'Templates/Test'
  templates:
    - uuid: ${v4(2)}
      template: 'Test template'
      name: 'Test template'
      groups:
        - name: 'Templates/Test'
      valuemaps:
        - uuid: ${v4(3)}
          name: 'Test value map'
          mappings:
            - value: '1'
              newvalue: Up
      items:
        - uuid: ${v4(4)}
          name: 'Test item'
          key: test.item
          valuemap:
            name: 'Test value map'
`;

describe('разрешение ссылок', () => {
  it('валидный шаблон – ни одной диагностики', () => {
    const { result } = analyze(BASE);
    expect(result.diagnostics).toEqual([]);
    expect(refs(result, 'template_group')).toHaveLength(1);
    expect(refs(result, 'valuemap')).toHaveLength(1);
  });

  it('valuemap: цель и разрешение', () => {
    const { result } = analyze(BASE);
    expect(refs(result, 'valuemap')[0].target).toEqual({
      kind: 'valuemap',
      host: 'Test template',
      name: 'Test value map',
    });
  });

  it('template_group: группа вне файла – предупреждение', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      groups:
        - name: 'Templates/Missing'
`;
    const { result } = analyze(yaml);
    const w = unresolved(result);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('Group "Templates/Missing" does not exist');
    expect(w[0].severity).toBe('warning');
  });

  it('master_item: зависимый айтем – ссылка разрешается', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Master'
          key: master.item
        - uuid: ${v4(5)}
          name: 'Dependent'
          key: dep.item
          type: DEPENDENT
          master_item:
            key: master.item
`;
    const { result } = analyze(yaml);
    const mi = refs(result, 'master_item');
    expect(mi).toHaveLength(1);
    expect(mi[0].target).toEqual({ kind: 'item', host: 'T', key: 'master.item' });
    expect(result.diagnostics).toEqual([]);
  });

  it('master_item: мастер вне файла – предупреждение', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(5)}
          name: 'Dependent'
          key: dep.item
          type: DEPENDENT
          master_item:
            key: missing.item
`;
    const { result } = analyze(yaml);
    const w = unresolved(result);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('value "missing.item" not found');
  });

  it('graph_item: элемент графа – ссылка разрешается', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Item'
          key: graphed.item
  graphs:
    - uuid: ${v4(6)}
      name: 'Test graph'
      graph_items:
        - sortorder: '1'
          color: 009600
          item:
            host: 'T'
            key: graphed.item
`;
    const { result } = analyze(yaml);
    const gi = refs(result, 'graph_item');
    expect(gi).toHaveLength(1);
    expect(gi[0].target).toEqual({ kind: 'item', host: 'T', key: 'graphed.item' });
    expect(result.diagnostics).toEqual([]);
  });

  it('graph_item: айтем вне файла – предупреждение', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
  graphs:
    - uuid: ${v4(6)}
      name: 'Test graph'
      graph_items:
        - sortorder: '1'
          color: 009600
          item:
            host: 'T'
            key: missing.item
`;
    const { result } = analyze(yaml);
    const w = unresolved(result);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('Cannot find item "missing.item" on "T"');
  });

  it('trigger_dependency: разрешается по имени и выражению', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Item'
          key: trig.item
          triggers:
            - uuid: ${v4(7)}
              expression: 'last(/T/trig.item)>0'
              name: 'Trigger A'
              priority: WARNING
            - uuid: ${v4(8)}
              expression: 'last(/T/trig.item)>5'
              name: 'Trigger B'
              priority: HIGH
              dependencies:
                - name: 'Trigger A'
                  expression: 'last(/T/trig.item)>0'
`;
    const { result } = analyze(yaml);
    const dep = refs(result, 'trigger_dependency');
    expect(dep).toHaveLength(1);
    expect(dep[0].target).toEqual({
      kind: 'trigger',
      name: 'Trigger A',
      expression: 'last(/T/trig.item)>0',
      recovery_expression: '',
    });
    expect(result.diagnostics).toEqual([]);
  });

  it('trigger_dependency: триггер вне файла – предупреждение', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Item'
          key: trig.item
          triggers:
            - uuid: ${v4(8)}
              expression: 'last(/T/trig.item)>5'
              name: 'Trigger B'
              priority: HIGH
              dependencies:
                - name: 'Missing trigger'
                  expression: 'last(/T/trig.item)>0'
`;
    const { result } = analyze(yaml);
    const w = unresolved(result);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('Trigger "Missing trigger" does not exist');
  });

  it('parent_discovery_rule: прототип правила ссылается на родительское', () => {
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
    const { result } = analyze(yaml);
    const pdr = refs(result, 'parent_discovery_rule');
    expect(pdr).toHaveLength(1);
    expect(pdr[0].target).toEqual({ kind: 'discovery_rule', host: 'T', key: 'parent.rule' });
    expect(result.diagnostics).toEqual([]);
  });

  it('host_group: group_links хост-прототипа – предупреждение при отсутствии', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      discovery_rules:
        - uuid: ${v4(10)}
          name: 'Rule'
          key: disc.rule
          type: ZABBIX_ACTIVE
          host_prototypes:
            - uuid: ${v4(12)}
              host: 'Host {#HOST}'
              group_links:
                - group:
                    name: 'Discovered hosts'
`;
    const { result } = analyze(yaml);
    const hg = refs(result, 'host_group');
    expect(hg).toHaveLength(1);
    expect(hg[0].target).toEqual({ kind: 'host_group', name: 'Discovered hosts' });
    const w = unresolved(result);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('Group "Discovered hosts" does not exist');
  });
});

describe('выражения и формулы (через core/lang)', () => {
  const TRIG = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Item'
          key: used.item
          triggers:
            - uuid: ${v4(7)}
              expression: 'last(/T/used.item)>0'
              name: 'Trigger A'
              priority: WARNING
`;

  it('expression_item: запрос /host/key разрешается', () => {
    const { result } = analyze(TRIG);
    const expr = refs(result, 'expression_item');
    expect(expr).toHaveLength(1);
    expect(expr[0].target).toEqual({ kind: 'item', host: 'T', key: 'used.item' });
    expect(result.diagnostics).toEqual([]);
  });

  it('expression_item: позиции host/key внутри выражения (parts)', () => {
    const { result, yaml } = analyze(TRIG);
    const expr = refs(result, 'expression_item')[0];
    expect(yaml.slice(expr.range.start, expr.range.end)).toBe('/T/used.item');
    expect(yaml.slice(expr.parts!.hostRange!.start, expr.parts!.hostRange!.end)).toBe('T');
    expect(yaml.slice(expr.parts!.itemRange.start, expr.parts!.itemRange.end)).toBe('used.item');
  });

  it('expression_item: айтем вне файла – предупреждение', () => {
    const yaml = TRIG.replace('last(/T/used.item)>0', 'last(/T/missing.item)>0');
    const { result } = analyze(yaml);
    const w = unresolved(result);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('Cannot find item "missing.item" on "T"');
  });

  it('formula_item: формула с пустым хостом → текущий шаблон', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Source'
          key: src.item
        - uuid: ${v4(9)}
          name: 'Calc'
          key: calc.item
          type: CALCULATED
          params: 'last(//src.item)*2'
`;
    const { result, yaml: text } = analyze(yaml);
    const f = refs(result, 'formula_item');
    expect(f).toHaveLength(1);
    expect(f[0].target).toEqual({ kind: 'item', host: 'T', key: 'src.item' });
    expect(f[0].parts!.hostRange).toBeNull();
    expect(text.slice(f[0].parts!.itemRange.start, f[0].parts!.itemRange.end)).toBe('src.item');
    expect(result.diagnostics).toEqual([]);
  });

  it('старый синтаксис (5.0): {host:key.func()} – ссылка на айтем', () => {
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
    const { result } = analyze(yaml, '5.0');
    const expr = refs(result, 'expression_item');
    expect(expr).toHaveLength(1);
    expect(expr[0].target).toEqual({ kind: 'item', host: 'T', key: 'old.item' });
    expect(result.diagnostics).toEqual([]);
  });

  it('старая формула (5.0 CALCULATED): last(host:key) – ссылка на айтем', () => {
    const yaml = `zabbix_export:
  version: '5.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Source'
          key: src.item
        - uuid: ${v4(9)}
          name: 'Calc'
          key: calc.item
          type: CALCULATED
          params: 'last(T:src.item)*2'
`;
    const { result } = analyze(yaml, '5.0');
    const f = refs(result, 'formula_item');
    expect(f).toHaveLength(1);
    expect(f[0].target).toEqual({ kind: 'item', host: 'T', key: 'src.item' });
    expect(result.diagnostics).toEqual([]);
  });

  it('screen_item (5.0): ресурс экрана – граф и айтем', () => {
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
                name: 'Missing graph'
            - resourcetype: '1'
              resource:
                host: 'T'
                key: screen.item
`;
    const { result } = analyze(yaml, '5.0');
    const si = refs(result, 'screen_item');
    expect(si).toHaveLength(2);
    // граф 'Missing graph' не найден; айтем screen.item разрешается
    const w = unresolved(result);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('Cannot find graph "Missing graph" on "T"');
  });
});

describe('дашборды', () => {
  const DASH = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Item'
          key: widget.item
      dashboards:
        - uuid: ${v4(13)}
          name: 'Test dashboard'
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
                        key: widget.item
                    - type: GRAPH
                      name: graphid
                      value:
                        host: 'T'
                        name: 'Widget graph'
                    - type: GROUP
                      name: groupid
                      value:
                        name: 'Discovered hosts'
  graphs:
    - uuid: ${v4(6)}
      name: 'Widget graph'
      graph_items:
        - sortorder: '1'
          color: 009600
          item:
            host: 'T'
            key: widget.item
`;

  it('виджеты: ссылки на айтем, граф и группу', () => {
    const { result } = analyze(DASH);
    expect(refs(result, 'dashboard_item')).toHaveLength(1);
    expect(refs(result, 'dashboard_graph')).toHaveLength(1);
    expect(refs(result, 'dashboard_group')).toHaveLength(1);
    // айтем и граф разрешаются, группа – нет
    const w = unresolved(result);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('Group "Discovered hosts" does not exist');
  });

  it('dashboard_item: цель', () => {
    const { result } = analyze(DASH);
    expect(refs(result, 'dashboard_item')[0].target).toEqual({
      kind: 'item',
      host: 'T',
      key: 'widget.item',
    });
    expect(refs(result, 'dashboard_graph')[0].target).toEqual({
      kind: 'graph',
      host: 'T',
      name: 'Widget graph',
    });
  });
});

describe('UUID', () => {
  it('неверный формат – ошибка uuid-format', () => {
    const yaml = BASE.replace(v4(4), 'not-a-uuid');
    const { result } = analyze(yaml);
    const e = result.diagnostics.filter((d) => d.code === 'uuid-format');
    expect(e).toHaveLength(1);
    expect(e[0].severity).toBe('error');
    expect(e[0].message).toContain('Invalid parameter');
  });

  it('неверная версия (не v4) – ошибка', () => {
    // символ 12 – «5» вместо «4»; буквы – чтобы YAML не типизировал как число
    const bad = '0'.repeat(12) + '5' + '000' + '8' + 'abcdef00000' + '0004';
    const yaml = BASE.replace(v4(4), bad);
    const { result } = analyze(yaml);
    expect(result.diagnostics.some((d) => d.code === 'uuid-format')).toBe(true);
  });

  it('дубликат UUID – ошибка uuid-duplicate', () => {
    const yaml = `zabbix_export:
  version: '8.0'
  templates:
    - uuid: ${v4(2)}
      template: 'T'
      name: 'T'
      items:
        - uuid: ${v4(4)}
          name: 'Item 1'
          key: item.one
        - uuid: ${v4(4)}
          name: 'Item 2'
          key: item.two
`;
    const { result } = analyze(yaml);
    const d = result.diagnostics.filter((x) => x.code === 'uuid-duplicate');
    expect(d).toHaveLength(1);
    expect(d[0].severity).toBe('error');
    expect(d[0].message).toContain('already exists');
  });

  it('валидные уникальные UUID – без ошибок', () => {
    const { result } = analyze(BASE);
    expect(result.diagnostics.filter((d) => d.code.startsWith('uuid'))).toEqual([]);
  });
});

describe('buildReferenceIndex', () => {
  it('возвращает объекты и ссылки без диагностик', () => {
    const index = buildReferenceIndex(BASE, '8.0');
    expect(index.objects.some((o) => o.type === 'item' && o.key === 'test.item')).toBe(true);
    expect(index.references.some((r) => r.kind === 'valuemap')).toBe(true);
  });
});
