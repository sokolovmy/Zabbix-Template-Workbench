import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectVersion,
  isZabbixExport,
  validateDocumentCore,
} from '../../src/extension/diagnostics';

const SCHEMAS = join(process.cwd(), 'schemas');
const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');

describe('detectVersion', () => {
  it('finds version in a zabbix_export document', () => {
    const text = "zabbix_export:\n  version: '8.2'\n  templates: []\n";
    expect(detectVersion(text)).toBe('8.2');
  });

  it('finds version without quotes', () => {
    const text = 'zabbix_export:\n  version: 8.2\n';
    expect(detectVersion(text)).toBe('8.2');
  });

  it('returns null for non-zabbix_export documents', () => {
    expect(detectVersion('foo: bar\n')).toBeNull();
    expect(detectVersion('')).toBeNull();
    expect(detectVersion('# comment\nzabbix_export:\n')).toBeNull();
  });

  it('returns null when version is missing', () => {
    expect(detectVersion('zabbix_export:\n  templates: []\n')).toBeNull();
  });
});

describe('isZabbixExport', () => {
  it('true for zabbix_export with version', () => {
    expect(isZabbixExport("zabbix_export:\n  version: '8.2'\n")).toBe(true);
  });
  it('false otherwise', () => {
    expect(isZabbixExport('hello: world\n')).toBe(false);
    expect(isZabbixExport('zabbix_export:\n')).toBe(false);
  });
});

describe('validateDocumentCore', () => {
  it('returns no diagnostics for a valid template', () => {
    const text = readFileSync(join(CORPUS, '8.2', 'src', 'template_app_docker.yaml'), 'utf8');
    const result = validateDocumentCore(text, SCHEMAS);
    expect(result.version).toBe('8.2');
    expect(result.diagnostics).toEqual([]);
    expect(result.parseErrors).toEqual([]);
  });

  it('returns a validation error for a bad-type mutant', () => {
    const text = readFileSync(
      join(CORPUS, '8.2', 'mut', 'template_app_docker.bad-type.yaml'),
      'utf8',
    );
    const result = validateDocumentCore(text, SCHEMAS);
    expect(result.version).toBe('8.2');
    expect(result.diagnostics.length).toBeGreaterThan(0);
    const errors = result.diagnostics.filter((d) => d.severity === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].message).toContain('Invalid tag');
  });

  it('returns no diagnostics for a no-version mutant (version not detected)', () => {
    const text = readFileSync(
      join(CORPUS, '8.2', 'mut', 'template_app_docker.no-version.yaml'),
      'utf8',
    );
    const result = validateDocumentCore(text, SCHEMAS);
    expect(result.version).toBeNull();
    expect(result.diagnostics).toEqual([]);
  });

  it('returns an unsupported-version error for an unknown version', () => {
    const text = "zabbix_export:\n  version: '9.9'\n";
    const result = validateDocumentCore(text, SCHEMAS);
    expect(result.version).toBe('9.9');
    expect(result.diagnostics.length).toBe(1);
    expect(result.diagnostics[0].message).toContain('Unsupported Zabbix version');
    expect(result.diagnostics[0].severity).toBe('error');
  });

  it('returns no diagnostics for a non-zabbix document', () => {
    const result = validateDocumentCore('foo: bar\n', SCHEMAS);
    expect(result.version).toBeNull();
    expect(result.diagnostics).toEqual([]);
  });

  it('returns a parse error diagnostic for malformed YAML', () => {
    const text = "zabbix_export:\n  version: '8.2'\n  bad: [unclosed\n";
    const result = validateDocumentCore(text, SCHEMAS);
    expect(result.version).toBe('8.2');
    expect(result.parseErrors.length).toBeGreaterThan(0);
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });

  it('V3: верхнеуровневый screens удаляется из проверки для 5.0/5.2 (CImportValidator)', () => {
    const withScreens = (version: string) =>
      `zabbix_export:\n  version: '${version}'\n  date: '2024-05-13T13:55:05Z'\n  screens:\n    - screenid: '1'\n      name: test\n`;
    for (const version of ['5.0', '5.2']) {
      const result = validateDocumentCore(withScreens(version), SCHEMAS);
      expect(result.version, version).toBe(version);
      expect(result.diagnostics, version).toEqual([]);
    }
  });

  it('V3: для 6.0 screens – обычный тег, unexpected tag (удаление только 5.0/5.2)', () => {
    const result = validateDocumentCore(
      "zabbix_export:\n  version: '6.0'\n  date: '2024-05-13T13:55:05Z'\n  screens:\n    - screenid: '1'\n",
      SCHEMAS,
    );
    expect(result.diagnostics.map((d) => d.message)).toEqual([
      'Invalid tag "/zabbix_export": unexpected tag "screens".',
    ]);
  });
});
