import { describe, expect, it } from 'vitest';
import { relocateTrigger } from '../../src/core/edit/relocate';
import { locateObjects } from '../../src/core/form/locate';
import { parseDocument } from '../../src/core/document';
import { FORMATS, TEMPLATE, TRIGGER_ID } from '../host/template-3formats';

const trigger = (text: string) => locateObjects(text).find((o) => o.kind === 'trigger')!;

describe('перенос триггера по правилам Zabbix', () => {
  for (const format of FORMATS) {
    it(`${format}: два item – в корень, снова один – обратно в item`, () => {
      const source = TEMPLATE[format];
      expect(relocateTrigger(source, TRIGGER_ID)).toBe(source);
      const two = source.replace('item.one)=0', 'item.one)=0 and last(/T/item.two)=0');
      const top = relocateTrigger(two, TRIGGER_ID);
      expect(parseDocument(top).errors).toEqual([]);
      expect(trigger(top).editPath).not.toContain('items');
      const back = relocateTrigger(top.replace(' and last(/T/item.two)=0', ''), TRIGGER_ID);
      expect(parseDocument(back).errors).toEqual([]);
      expect(trigger(back).editPath).toContain('items');
      if (format === 'json') expect(() => JSON.parse(back)).not.toThrow();
    });
  }

  it('yaml: прототип переезжает между правилом и прототипом item', () => {
    const source = `zabbix_export:
  version: '7.0'
  templates:
    - uuid: 0123456789ab4def8123456789abcdef
      template: T
      name: T
      discovery_rules:
        - uuid: 3123456789ab4def8123456789abcdef
          name: LLD
          key: lld
          item_prototypes:
            - uuid: 4123456789ab4def8123456789abcdef
              name: P
              key: 'p[{#N}]'
              trigger_prototypes:
                - uuid: 5123456789ab4def8123456789abcdef
                  expression: 'last(/T/p[{#N}])=0 and last(/T/q)=1'
                  name: TP
`;
    const id = '5123456789ab4def8123456789abcdef';
    const up = relocateTrigger(source, id);
    expect(up).toContain('\n          trigger_prototypes:\n            - uuid: 5123');
    const down = relocateTrigger(up.replace(' and last(/T/q)=1', ''), id);
    expect(down).toContain('\n              trigger_prototypes:\n                - uuid: 5123');
  });
});
