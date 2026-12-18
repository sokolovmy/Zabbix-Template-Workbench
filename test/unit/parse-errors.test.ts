import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { validateDocumentCore } from '../../src/extension/diagnostics';

const schemas = path.resolve(__dirname, '../../schemas');

const item = (n: number) => `        - uuid: ${String(n).padStart(32, '1')}
          name: Item ${n}
          key: item.${n}
`;
const base = `zabbix_export:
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
${Array.from({ length: 40 }, (_v, i) => item(i + 1)).join('')}`;

describe('синтаксические ошибки не порождают лавину диагностик', () => {
  const cases: Array<[string, string]> = [
    ['табуляция в отступе', base.replace('      name: T\n', '\tname: T\n')],
    ['неверный отступ', base.replace('      name: T\n', '     name: T\n')],
    ['ключ без двоеточия', base.replace('      template: T\n', '      template T\n')],
    ['незакрытая кавычка', base.replace('      name: T\n', "      name: 'T\n")],
  ];
  for (const [name, text] of cases) {
    it(name, () => {
      const { diagnostics } = validateDocumentCore(text, schemas, 'yaml');
      expect(diagnostics.length).toBe(1);
      const range = diagnostics[0].range;
      expect(range).not.toBeNull();
      const line = text.slice(0, range!.start).split('\n').length;
      expect(line).toBeLessThanOrEqual(10);
    });
  }
});
