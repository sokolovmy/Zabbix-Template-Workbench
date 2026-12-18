import { describe, expect, it } from 'vitest';
import { parseDocument } from '../../src/core/document';
import { detectVersion } from '../../src/core/versions';

const yaml = (v: string, eol = '\n', indent = '  ') =>
  [`zabbix_export:`, `${indent}version: ${v}`, `${indent}templates: []`, ''].join(eol);

describe('версия из текста и AST', () => {
  const cases: Array<[string, string, string | null]> = [
    ["'8.2'", yaml("'8.2'"), '8.2'],
    ['"8.2" (двойные кавычки)', yaml('"8.2"'), '8.2'],
    ['8.2 без кавычек', yaml('8.2'), '8.2'],
    ['8.0 без кавычек остаётся 8.0', yaml('8.0'), '8.0'],
    ['комментарий после значения', yaml("'7.4' # версия"), '7.4'],
    ['CRLF', yaml("'8.2'", '\r\n'), '8.2'],
    ['отступ 4 пробела', yaml("'6.0'", '\n', '    '), '6.0'],
    ['BOM в начале', `\uFEFF${yaml("'8.2'")}`, '8.2'],
    ['версии нет', 'zabbix_export:\n  templates: []\n', null],
    ['не zabbix_export', 'other:\n  version: 8.2\n', null],
  ];
  for (const [name, text, expected] of cases) {
    it(`yaml: ${name}`, () => {
      expect(parseDocument(text, 'yaml').version).toBe(expected);
      expect(detectVersion(text)).toBe(expected);
    });
  }

  it('xml', () => {
    const text =
      '<?xml version="1.0"?>\n<zabbix_export>\n  <version>8.2</version>\n</zabbix_export>';
    expect(parseDocument(text, 'xml').version).toBe('8.2');
  });

  it('json', () => {
    expect(parseDocument('{"zabbix_export": {"version": "8.2"}}', 'json').version).toBe('8.2');
    expect(
      parseDocument('{\n "zabbix_export" : {\n  "version" : "7.0"\n }\n}', 'json').version,
    ).toBe('7.0');
  });
});
