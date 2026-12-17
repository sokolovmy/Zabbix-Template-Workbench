import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/core/edit';
import { validateDocumentCore } from '../../src/extension/diagnostics';

const SCHEMAS = join(process.cwd(), 'schemas');
const FIX = join(process.cwd(), 'test', 'fixtures', 'document');

const FORMATS = ['yaml', 'xml', 'json'] as const;
type Format = (typeof FORMATS)[number];
const EXT: Record<Format, string> = { yaml: '.yaml', xml: '.xml', json: '.json' };
/** Сегмент пути к первому шаблону: XML – ключ записи, YAML/JSON – индекс. */
const TPL_SEG: Record<Format, string | number> = { yaml: 0, xml: 'template', json: 0 };

describe('X2c: round-trip правок в трёх форматах', () => {
  for (const f of FORMATS) {
    it(`${f}: смена поля, валидация, возврат – файл совпадает побайтно`, () => {
      const text = readFileSync(join(FIX, `base${EXT[f]}`), 'utf8');
      const path = ['zabbix_export', 'templates', TPL_SEG[f], 'name'];
      const changed = applyEdits(text, [{ kind: 'set', path, value: 'T2' }], {
        schemasDir: SCHEMAS,
      });
      expect(changed.replacements.length, `${f}: замен нет`).toBeGreaterThan(0);
      const check = validateDocumentCore(changed.text, SCHEMAS, f);
      expect(
        check.diagnostics.filter((d) => d.severity === 'error'),
        f,
      ).toEqual([]);
      const back = applyEdits(changed.text, [{ kind: 'set', path, value: 'T' }], {
        schemasDir: SCHEMAS,
      });
      expect(back.text, f).toBe(text);
    });
  }
});

const TWO_ITEMS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<zabbix_export>
    <version>8.2</version>
    <templates>
        <template>
            <uuid>0123456789ab4def8123456789abcdef</uuid>
            <template>T</template>
            <name>T</name>
            <groups>
                <group>
                    <name>Templates</name>
                </group>
            </groups>
            <items>
                <item>
                    <uuid>0123456789ab4def8123456789abcffe</uuid>
                    <key>k1</key>
                    <name>n1</name>
                </item>
                <item>
                    <uuid>0123456789ab4def8123456789abcfff</uuid>
                    <key>k2</key>
                    <name>n2</name>
                </item>
            </items>
        </template>
    </templates>
</zabbix_export>
`;

describe('X2c: XML – перенумерация тегов при удалении', () => {
  it('удаление первого item перенумеровывает хвост группы', () => {
    const result = applyEdits(
      TWO_ITEMS_XML,
      [{ kind: 'remove', path: ['zabbix_export', 'templates', 'template', 'items', 'item'] }],
      { schemasDir: SCHEMAS },
    );
    expect(result.replacements.length).toBeGreaterThan(0);
    expect(result.text.includes('<item1>')).toBe(false);
    expect(result.text.match(/<item>/g)?.length).toBe(1);
    const check = validateDocumentCore(result.text, SCHEMAS, 'xml');
    expect(check.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });
});
