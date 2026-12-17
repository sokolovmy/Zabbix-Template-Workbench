import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_SELECTOR,
  detectFormat,
  isZabbixDocument,
  parseDocument,
} from '../../src/core/document';
import { validateDocumentCore } from '../../src/extension/diagnostics';

const SCHEMAS = join(process.cwd(), 'schemas');
const FIX = join(process.cwd(), 'test', 'fixtures', 'document');

const FORMATS = ['yaml', 'xml', 'json'] as const;
type Format = (typeof FORMATS)[number];
const EXT: Record<Format, string> = { yaml: '.yaml', xml: '.xml', json: '.json' };

function text(name: string, format: Format): string {
  return readFileSync(join(FIX, `${name}${EXT[format]}`), 'utf8');
}

describe('parseDocument (X2a)', () => {
  it('определяет формат по языку и по содержимому', () => {
    for (const f of FORMATS) {
      expect(detectFormat(text('base', f), f), f).toBe(f);
      expect(detectFormat(text('base', f)), 'без языка').toBe(f);
    }
    expect(detectFormat('foo: bar\n', 'yaml')).toBe('yaml');
  });

  it('возвращает версию для каждого формата', () => {
    for (const f of FORMATS) {
      expect(parseDocument(text('base', f), f).version, f).toBe('8.2');
    }
    for (const f of FORMATS) {
      expect(parseDocument(text('no-version', f), f).version, f).toBeNull();
    }
  });

  it('isZabbixDocument: zabbix_export в любом формате', () => {
    for (const f of FORMATS) expect(isZabbixDocument(text('base', f)), f).toBe(true);
    expect(isZabbixDocument('foo: bar\n')).toBe(false);
    expect(isZabbixDocument('')).toBe(false);
  });

  it('DOCUMENT_SELECTOR покрывает yaml/xml/json и file/untitled', () => {
    const s = JSON.stringify(DOCUMENT_SELECTOR);
    for (const lang of FORMATS) expect(s, lang).toContain(lang);
    expect(s).toContain('file');
    expect(s).toContain('untitled');
  });
});

describe('X2a: один шаблон в трёх форматах – одинаковый набор диагностик по путям', () => {
  const errorPaths = (name: string, f: Format): string[] =>
    validateDocumentCore(text(name, f), SCHEMAS, f)
      .diagnostics.filter((d) => d.severity === 'error')
      .map((d) => `${d.code}:${d.path}`)
      .sort();

  const EXPECTED: Record<string, string[]> = {
    'base': [],
    'extra-tag': ['unexpected-tag:/zabbix_export/templates/template(1)'],
    'bad-const': ['unexpected-constant:/zabbix_export/templates/template(1)/wizard_ready'],
    'bad-type': ['scalar-expected:/zabbix_export/templates/template(1)/uuid'],
    'missing-tag': ['missing-tag:/zabbix_export/templates/template(1)'],
    'no-version': ['missing-version:/zabbix_export'],
  };

  for (const name of Object.keys(EXPECTED)) {
    it(`мутант ${name}: пути совпадают во всех форматах`, () => {
      const paths = FORMATS.map((f) => errorPaths(name, f));
      expect(paths[0], 'yaml').toEqual(EXPECTED[name]);
      expect(paths[1], 'xml').toEqual(paths[0]);
      expect(paths[2], 'json').toEqual(paths[0]);
    });
  }
});

describe('X2a: прямой вызов парсеров вне ядра запрещён', () => {
  it('src/extension не импортирует parseYaml/parseXml/parseJson', () => {
    const dir = join(process.cwd(), 'src', 'extension');
    const bad: string[] = [];
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue;
      const src = readFileSync(join(dir, file), 'utf8');
      if (/core\/parse\/(yaml|xml|json)/.test(src)) bad.push(file);
    }
    expect(bad).toEqual([]);
  });
});
