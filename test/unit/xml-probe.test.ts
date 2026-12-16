import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstNode, ScalarValue } from '../../docs/contracts/ast';
import { parseXml } from '../../src/core/parse/xml';

type Comparable = [string, unknown];

function canonKey(v: ScalarValue): Comparable {
  if (typeof v === 'number') return ['num', v];
  if (typeof v === 'string' && /^(?:0|-?[1-9][0-9]*)$/.test(v) && String(Number(v)) === v) {
    return ['num', Number(v)];
  }
  if (typeof v === 'string') return ['s', v];
  if (typeof v === 'boolean') return ['b', v];
  return ['n', null];
}

function cmp(node: AstNode): Comparable {
  switch (node.kind) {
    case 'document':
      return cmp(node.root);
    case 'mapping': {
      const v = node.entries.map((e) => [canonKey(e.key.value), cmp(e.value)]);
      return v.length === 0 ? ['arr', []] : ['obj', v];
    }
    case 'sequence':
      return ['arr', node.items.map(cmp)];
    case 'entry':
      return cmp(node.value);
    case 'scalar': {
      const val = node.value;
      if (val === null) return ['n', null];
      if (typeof val === 'string') return ['s', val];
      if (typeof val === 'boolean') return ['b', val];
      if (typeof val === 'number') return ['num', val];
      return ['num', String(val)];
    }
  }
}

interface Golden {
  t: string;
  v?: unknown;
}

function gold(node: Golden): Comparable {
  switch (node.t) {
    case 'obj': {
      const pairs = node.v as [Golden, Golden][];
      return pairs.length === 0
        ? ['arr', []]
        : ['obj', pairs.map(([k, e]) => [goldKey(k), gold(e)])];
    }
    case 'arr':
      return ['arr', (node.v as Golden[]).map(gold)];
    case 's':
      return ['s', node.v as string];
    case 'i':
    case 'd':
      return ['num', node.v as number | string];
    case 'b':
      return ['b', node.v as boolean];
    case 'n':
      return ['n', null];
    default:
      return ['err', node.t];
  }
}

function goldKey(k: Golden): Comparable {
  if (k.t === 'i') return ['num', k.v as number];
  if (k.t === 's') return canonKey(k.v as string);
  return ['s', String(k.v)];
}

interface ProbeCase {
  c: string;
  ok: boolean;
  d?: Golden;
  e?: string;
}

const cases = JSON.parse(
  readFileSync(join(process.cwd(), 'test', 'fixtures', 'xml-probe.json'), 'utf8'),
) as ProbeCase[];

describe('XML differential vs PHP CXmlImportReader (probe cases)', () => {
  for (const [idx, pc] of cases.entries()) {
    it(`case ${idx}: ${JSON.stringify(pc.c).slice(0, 60)}`, () => {
      const res = parseXml(pc.c);
      if (pc.ok) {
        expect(
          res.errors.map((e) => e.message),
          JSON.stringify(pc.c),
        ).toEqual([]);
        expect(cmp(res.document), JSON.stringify(pc.c)).toEqual(gold(pc.d as Golden));
      } else {
        expect(res.errors.length, JSON.stringify(pc.c)).toBeGreaterThan(0);
      }
    });
  }
});
