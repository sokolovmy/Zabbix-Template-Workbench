import { describe, expect, it } from 'vitest';
import { templateValues } from '../../src/extension/templateComplete';

const at = (source: string, language: string) =>
  templateValues(source.replace('|', ''), source.indexOf('|'), language);
const head = "zabbix_export:\n  version: '7.0'\n  templates:\n    - template: T\n      items:\n";

describe('подсказки значений в файле шаблона', () => {
  it.each([
    ['yaml', 'type: SIMPLE\n  key: icm|'],
    ['xml', '<type>SIMPLE</type>\n<key>icm|</key>'],
    ['json', '{"type": "SIMPLE",\n"key": "icm|"}'],
  ])('%s: ключи по типу', (language, source) => {
    const found = at(source, language);
    expect(found?.typed).toBe('icm');
    expect(found?.values).toContain('icmppingsec[<target>,,,,,<mode>]');
  });

  it.each([
    [
      'yaml',
      `${head}        - name: a\n          key: main\n        - name: b\n          master_item:\n            key: |\n`,
    ],
    [
      'xml',
      '<zabbix_export><version>7.0</version><templates><template><items><item><key>main</key></item><item><master_item>\n<key>|</key></master_item></item></items></template></templates></zabbix_export>',
    ],
    [
      'json',
      '{"zabbix_export":{"version":"7.0","templates":[{"items":[{"key":"main"},{"master_item":{\n"key":"|"}}]}]}}',
    ],
  ])('%s: master_item', (language, source) => {
    expect(at(source, language)?.values).toContain('main');
  });
});
