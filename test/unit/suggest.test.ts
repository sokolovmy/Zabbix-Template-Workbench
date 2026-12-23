import { templateValues } from '../../src/extension/templateComplete';
import { describe, expect, it } from 'vitest';
import { lldMacros, suggest } from '../../src/core/complete/suggest';

const data = { macros: lldMacros("x = '{#FSNAME}'"), keys: ['vfs.fs.size'] };

describe('автодополнение', () => {
  it.each([
    ['var a = "{#F', 'javascript', '{#FSNAME}'],
    ['var a = {', 'javascript', '{#FSNAME}'],
    ['Zabbix.l', 'javascript', 'Zabbix.log('],
    ['1 + la', 'formula', 'last('],
    ['last(//vfs', 'formula', '//vfs.fs.size'],
  ])('%s', (before, language, expected) => {
    expect(suggest(before, language, data)?.options).toContain(expected);
  });
});

describe('макросы только своего правила', () => {
  const rule = (name: string, macro: string) =>
    `        - name: ${name}\n          key: ${name}\n          master_item:\n            key: raw.${name}\n` +
    `          item_prototypes:\n            - name: p\n              key: p.${name}\n              description: \n` +
    `          preprocessing:\n            - type: JAVASCRIPT\n              parameters:\n                - 'x = "{#${macro}}"'\n`;
  const text =
    "zabbix_export:\n  version: '7.0'\n  templates:\n    - template: T\n      discovery_rules:\n" +
    rule('a', 'MINE') +
    rule('b', 'OTHER');

  it('соседнее правило не подсказывается', () => {
    const at = text.indexOf('description: ') + 'description: '.length;
    const found = templateValues(`${text.slice(0, at)}{#${text.slice(at)}`, at + 2, 'yaml');
    expect(found?.values).toEqual(['{#MINE}']);
  });
});
