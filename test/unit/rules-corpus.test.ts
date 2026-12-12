import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Rule, ValueNode } from '../../docs/contracts/diagnostics';
import { XML } from '../../docs/contracts/diagnostics';
import { validateRules } from '../../src/core/rules/engine';
import { schemaHooks } from '../../src/core/schema/hooks';

const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');
const VERSIONS = ['6.0', '7.0', '7.4', '8.0', '8.2'];

/** Дамп CYamlImportReader::read() (scripts/php/yaml-dump.php) -> ValueNode. */
type Dump =
  | { t: 'obj'; v: [Dump, Dump][] }
  | { t: 'arr'; v: Dump[] }
  | { t: 's' | 'i' | 'b'; v: string | number | boolean }
  | { t: 'd'; v: number | 'INF' | '-INF' | 'NAN' }
  | { t: 'n' };

function toValue(d: Dump): ValueNode {
  switch (d.t) {
    case 's':
    case 'i':
    case 'b':
      return { kind: 'scalar', value: d.v as string | number | boolean, range: null };
    case 'd':
      return {
        kind: 'scalar',
        value: d.v === 'INF' ? 'INF' : d.v === '-INF' ? '-INF' : d.v === 'NAN' ? 'NAN' : d.v,
        range: null,
      };
    case 'n':
      return { kind: 'scalar', value: null, range: null };
    case 'arr':
      return { kind: 'list', range: null, items: d.v.map(toValue) };
    case 'obj': {
      const entries = new Map<string, ValueNode>();
      const keys: string[] = [];
      for (const [k, v] of d.v) {
        const key = String(
          toValue(k).kind === 'scalar' ? (toValue(k) as { value: unknown }).value : '',
        );
        if (!entries.has(key)) keys.push(key);
        entries.set(key, toValue(v));
      }
      return { kind: 'map', range: null, entries, keys };
    }
  }
}

const schemaCache = new Map<string, Rule>();
function rootRule(version: string): Rule {
  let schema = schemaCache.get(version);
  if (!schema) {
    schema = JSON.parse(
      readFileSync(join(process.cwd(), 'schemas', `${version}.json`), 'utf8'),
    ) as Rule;
    schemaCache.set(version, schema);
  }
  return {
    type: XML.ARRAY,
    rules: { zabbix_export: { ...schema, type: schema.type | XML.REQUIRED } },
  };
}

function yamlFiles(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.yaml')) : [];
}

function run(version: string, file: string) {
  const dump = JSON.parse(readFileSync(file + '.parsed.json', 'utf8')) as Dump;
  return validateRules(rootRule(version), toValue(dump), '/', {
    format: 'yaml',
    strict: true,
    preview: true,
    // V2: партии 7.0+ известны реестру; id 5.x–6.x – unknown-hook (info, партия V3).
    hooks: schemaHooks(version),
  });
}

describe('движок правил на корпусе (эталон oracle.php)', () => {
  for (const version of VERSIONS) {
    describe(version, () => {
      const srcDir = join(CORPUS, version, 'src');
      const mutDir = join(CORPUS, version, 'mut');

      it('оригиналы проходят без error-диагностик', () => {
        for (const file of yamlFiles(srcDir)) {
          const r = run(version, join(srcDir, file));
          const errs = r.diagnostics.filter((d) => d.severity === 'error');
          expect(
            errs.map((d) => d.message),
            file,
          ).toEqual([]);
        }
      });

      it('первая error совпадает с ожидаемой', () => {
        for (const file of yamlFiles(mutDir)) {
          const expected = JSON.parse(
            readFileSync(join(mutDir, file) + '.expected.json', 'utf8'),
          ) as { ok: boolean; error?: string };
          expect(expected.ok, file).toBe(false);
          const errs = run(version, join(mutDir, file)).diagnostics.filter(
            (d) => d.severity === 'error',
          );
          expect(errs.length, file).toBeGreaterThan(0);
          expect(errs[0].message, file).toBe(expected.error);
        }
      });

      if (version !== '6.0') {
        it('7.0+: партия V2 покрыта – unknown-hook отсутствует', () => {
          for (const dir of [srcDir, mutDir]) {
            for (const file of yamlFiles(dir)) {
              const unknown = run(version, join(dir, file)).diagnostics.filter(
                (d) => d.code === 'unknown-hook',
              );
              expect(
                unknown.map((d) => d.fn),
                file,
              ).toEqual([]);
            }
          }
        });
      }
    });
  }
});
