import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { buildModel } from '../../src/core/model/model';

const schemas = path.resolve(__dirname, '../../schemas');

const text = `zabbix_export:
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
        - uuid: 1123456789ab4def8123456789abcdef
          name: Item one
          key: item.one
          triggers:
            - uuid: 2123456789ab4def8123456789abcdef
              expression: 'last(/T/item.one)=0'
              name: Trigger one
      discovery_rules:
        - uuid: 3123456789ab4def8123456789abcdef
          name: LLD
          key: lld.key
          item_prototypes:
            - uuid: 4123456789ab4def8123456789abcdef
              name: 'Proto {#N}'
              key: 'proto[{#N}]'
          trigger_prototypes:
            - uuid: 5123456789ab4def8123456789abcdef
              expression: 'last(/T/proto[{#N}])=0'
              name: 'Trigger proto {#N}'
`;

describe('у узлов-групп дерева есть диапазон в тексте', () => {
  it('Triggers из вложенных в item триггеров не ведёт курсор внутрь item', () => {
    const group = [...buildModel(text, schemas, 'yaml').nodes.values()].find(
      (n) => n.kind === 'triggers',
    );
    expect(group?.range).toBeNull();
  });

  const model = buildModel(text, schemas, 'yaml');
  const expected: Record<string, string> = {
    'templates-root': 'templates',
    'items': 'items',
    'lld': 'discovery_rules',
    'item-prototypes': 'item_prototypes',
    'trigger-prototypes': 'trigger_prototypes',
  };
  for (const [kind, key] of Object.entries(expected)) {
    it(`${kind} → ключ ${key}`, () => {
      const nodes = [...model.nodes.values()].filter(
        (n) => n.kind === kind && n.parent !== undefined,
      );
      const group = nodes.find((n) => n.label !== 'LLD' || kind === 'lld') ?? nodes[0];
      expect(group, `узел ${kind} не найден`).toBeDefined();
      expect(group.range, `${kind}: нет диапазона`).not.toBeNull();
      expect(text.slice(group.range!.start, group.range!.end)).toBe(key);
    });
  }
});
