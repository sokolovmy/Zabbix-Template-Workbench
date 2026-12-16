import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstNode, ScalarValue } from '../../docs/contracts/ast';
import { parseJson } from '../../src/core/parse/json';

type Comparable = [string, unknown];

/** Ключ → канон: числовые строки (как PHP int-ключи) сводятся к ['num', n]. */
function canonKey(v: ScalarValue): Comparable {
  if (typeof v === 'number') return ['num', v];
  if (typeof v === 'string' && /^(?:0|-?[1-9][0-9]*)$/.test(v) && String(Number(v)) === v) {
    return ['num', Number(v)];
  }
  if (typeof v === 'string') return ['s', v];
  if (typeof v === 'boolean') return ['b', v];
  return ['n', null];
}

/** Число → канон: не-конечные как строки PHP (INF/-INF/NAN), -0 → 0. */
function canonNum(v: number): Comparable {
  if (Number.isNaN(v)) return ['num', 'NAN'];
  if (v === Infinity) return ['num', 'INF'];
  if (v === -Infinity) return ['num', '-INF'];
  return ['num', v === 0 ? 0 : v];
}

/**
 * AST → канон, сопоставимый с yenc()-дампом PHP:
 * - дубликаты ключей: значение последнего, позиция первого (PHP-ассоциативный
 *   массив);
 * - mapping с ключами 0..n-1 по порядку → 'arr' (PHP array_is_list);
 * - sequence → 'arr'.
 */
function cmp(node: AstNode): Comparable {
  switch (node.kind) {
    case 'document':
      return cmp(node.root);
    case 'mapping': {
      const order: string[] = [];
      const byKey = new Map<string, { canon: Comparable; val: Comparable }>();
      for (const e of node.entries) {
        const raw = String(e.key.value);
        const val = cmp(e.value);
        const existing = byKey.get(raw);
        if (existing) existing.val = val;
        else {
          order.push(raw);
          byKey.set(raw, { canon: canonKey(e.key.value), val });
        }
      }
      if (order.length === 0) return ['arr', []];
      const pairs = order.map((k) => byKey.get(k) as { canon: Comparable; val: Comparable });
      const isList = pairs.every((p, i) => p.canon[0] === 'num' && p.canon[1] === i);
      return isList
        ? ['arr', pairs.map((p) => p.val)]
        : ['obj', pairs.map((p) => [p.canon, p.val] as [Comparable, Comparable])];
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
      if (typeof val === 'number') return canonNum(val);
      return ['num', String(val)];
    }
  }
}

interface Golden {
  t: string;
  v?: unknown;
}

function goldNum(v: unknown): Comparable {
  if (v === 'INF' || v === '-INF' || v === 'NAN') return ['num', v];
  if (typeof v === 'number') return ['num', v === 0 ? 0 : v];
  return ['num', v];
}

function gold(node: Golden): Comparable {
  switch (node.t) {
    case 'obj': {
      const pairs = node.v as [Golden, Golden][];
      return pairs.length === 0
        ? ['arr', []]
        : ['obj', pairs.map(([k, e]) => [goldKey(k), gold(e)] as [Comparable, Comparable])];
    }
    case 'arr':
      return ['arr', (node.v as Golden[]).map(gold)];
    case 's':
      return ['s', node.v as string];
    case 'i':
    case 'd':
      return goldNum(node.v);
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
  readFileSync(join(process.cwd(), 'test', 'fixtures', 'json-probe.json'), 'utf8'),
) as ProbeCase[];

describe('JSON differential vs PHP CJsonImportReader (probe cases)', () => {
  for (const [idx, pc] of cases.entries()) {
    it(`case ${idx}: ${JSON.stringify(pc.c).slice(0, 60)}`, () => {
      const res = parseJson(pc.c);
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
