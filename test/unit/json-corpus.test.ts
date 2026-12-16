import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Rule, ValueMapNode, ValueNode } from '../../docs/contracts/diagnostics';
import { XML } from '../../docs/contracts/diagnostics';
import type { CompletionContext } from '../../docs/contracts/complete';
import { validateRules } from '../../src/core/rules/engine';
import { valueFromAst } from '../../src/core/rules/ast';
import { schemaHooks } from '../../src/core/schema/hooks';
import { completeAt } from '../../src/core/complete';
import { parseJson } from '../../src/core/parse/json';

const DIR = join(process.cwd(), 'test', 'fixtures', 'json');

/** Дамп CJsonImportReader::read() (scripts/php/json-dump.php) -> ValueNode. */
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

/** Структурное сравнение ValueNode без range (parser vs эталон reader'а). */
function struct(node: ValueNode): unknown {
  switch (node.kind) {
    case 'scalar': {
      const v = node.value;
      if (v === null) return ['n'];
      if (typeof v === 'string') return ['s', v];
      if (typeof v === 'boolean') return ['b', v];
      if (typeof v === 'number') return ['num', v];
      return ['s', String(v)];
    }
    case 'map':
      return ['map', node.keys.map((k) => [k, struct(node.entries.get(k) as ValueNode)])];
    case 'list':
      return ['list', node.items.map(struct)];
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

function versionOf(value: ValueNode): string | null {
  if (value.kind !== 'map') return null;
  const zbx = value.entries.get('zabbix_export');
  if (!zbx || zbx.kind !== 'map') return null;
  const v = zbx.entries.get('version');
  return v && v.kind === 'scalar' ? String(v.value) : null;
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(
    (f) => f.endsWith('.json') && !f.endsWith('.parsed.json') && !f.endsWith('.expected.json'),
  );
}

describe('JSON шаблон: парсер + движок правил (эталон oracle.php)', () => {
  for (const file of jsonFiles(DIR)) {
    const path = join(DIR, file);
    const text = readFileSync(path, 'utf8');

    it(`${file}: parseJson без ошибок`, () => {
      const res = parseJson(text);
      expect(
        res.errors.map((e) => e.message),
        file,
      ).toEqual([]);
    });

    it(`${file}: valueFromAst совпадает с CJsonImportReader::read()`, () => {
      const goldenPath = path + '.parsed.json';
      if (!existsSync(goldenPath)) return;
      const golden = JSON.parse(readFileSync(goldenPath, 'utf8')) as Dump;
      const mine = valueFromAst(parseJson(text).document);
      expect(struct(mine), file).toEqual(struct(toValue(golden)));
    });

    it(`${file}: диагностики совпадают с oracle.php`, () => {
      const expectedPath = path + '.expected.json';
      if (!existsSync(expectedPath)) return;
      const expected = JSON.parse(readFileSync(expectedPath, 'utf8')) as {
        ok: boolean;
        error?: string;
      };
      const value = valueFromAst(parseJson(text).document);
      const version = versionOf(value);
      expect(version, file).not.toBeNull();
      const r = validateRules(rootRule(version as string), value, '/', {
        format: 'json',
        strict: true,
        preview: true,
        hooks: schemaHooks(version as string),
      });
      const errs = r.diagnostics.filter((d) => d.severity === 'error');
      if (expected.ok) {
        expect(
          errs.map((d) => d.message),
          file,
        ).toEqual([]);
      } else {
        expect(errs.length, file).toBeGreaterThan(0);
        expect(errs[0].message, file).toBe(expected.error);
      }
    });
  }
});

describe('JSON: дополнение (completeAt) на ValueNode из parseJson', () => {
  it('предлагает ключи zabbix_export', () => {
    const text = ['{', '  "zabbix_export": {', '    "version": "6.4"', '  }', '}', ''].join('\n');
    expect(parseJson(text).errors).toEqual([]);
    const value = valueFromAst(parseJson(text).document);
    expect(value.kind).toBe('map');
    const zbx = (value as ValueMapNode).entries.get('zabbix_export');
    expect(zbx?.kind).toBe('map');
    const version = '6.4';
    const rule = rootRule(version);
    const zbxRule = (rule.rules as Record<string, Rule>).zabbix_export;
    const position = text.indexOf('"version"');
    const ctx: CompletionContext = {
      version,
      rule: zbxRule,
      data: zbx as ValueMapNode,
      siblings: (zbxRule.rules ?? {}) as Record<string, Rule>,
      text,
      position,
    };
    const result = completeAt(ctx);
    const keyLabels = result.items.filter((i) => i.kind === 'key').map((i) => i.label);
    expect(keyLabels).toContain('templates');
  });
});
