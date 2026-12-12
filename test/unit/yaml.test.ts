import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstNode, AstScalarNode, ScalarValue } from '../../docs/contracts/ast';
import { parseYaml } from '../../src/core/parse/yaml';

const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');
const VERSIONS = ['6.0', '7.0', '7.4', '8.0', '8.2'];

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
      // PHP: пустой массив неразличим между seq и map (array_is_list([])=true)
      return v.length === 0 ? ['arr', []] : ['obj', v];
    }
    case 'sequence':
      return ['arr', node.items.map(cmp)];
    case 'entry':
      return cmp(node.value);
    case 'scalar':
      return cmpScalar(node.value);
  }
}

function cmpScalar(v: ScalarValue): Comparable {
  if (v === null) return ['n', null];
  if (typeof v === 'string') return ['s', v];
  if (typeof v === 'boolean') return ['b', v];
  if (v === Infinity) return ['num', 'INF'];
  if (v === -Infinity) return ['num', '-INF'];
  if (Number.isNaN(v)) return ['num', 'NAN'];
  return ['num', v];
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

function fixtures(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.yaml')) : [];
}

describe('yaml parser vs CYamlImportReader (corpus)', () => {
  describe.each(VERSIONS)('%s', (version) => {
    for (const dir of ['src', 'mut']) {
      it(`${dir}: данные совпадают с PHP-эталоном`, () => {
        const full = join(CORPUS, version, dir);
        expect(fixtures(full).length, full).toBeGreaterThan(0);
        for (const file of fixtures(full)) {
          const path = join(full, file);
          const goldenPath = path + '.parsed.json';
          expect(existsSync(goldenPath), `missing ${goldenPath}`).toBe(true);
          const text = readFileSync(path, 'utf8');
          const res = parseYaml(text);
          expect(
            res.errors,
            `${file}: ${res.errors.map((e) => `${e.line}: ${e.message}`).join('; ')}`,
          ).toEqual([]);
          const want = gold(JSON.parse(readFileSync(goldenPath, 'utf8')) as Golden);
          expect(cmp(res.document), file).toEqual(want);
        }
      });
    }
  });
});

function firstValue(text: string, key: string): AstScalarNode | null {
  const res = parseYaml(text);
  if (res.document.root.kind !== 'mapping') return null;
  for (const e of res.document.root.entries) {
    if (e.key.value === key && e.value.kind === 'scalar') return e.value;
  }
  return null;
}

describe('типизация Symfony YAML (не failsafe)', () => {
  it('числа, булевы, null, даты', () => {
    expect(firstValue('description: 5', 'description')?.value).toBe(5);
    expect(firstValue("description: '5'", 'description')?.value).toBe('5');
    expect(firstValue('description: 5.5', 'description')?.value).toBe(5.5);
    expect(firstValue('description: +5', 'description')?.value).toBe(5);
    expect(firstValue('description: -0', 'description')?.value).toBe('-0');
    expect(firstValue('description: 0777', 'description')?.value).toBe(511);
    expect(firstValue('description: 0o17', 'description')?.value).toBe(15);
    expect(firstValue('description: 1_000', 'description')?.value).toBe(1000);
    expect(firstValue('description: 0x1F', 'description')?.value).toBe(31);
    expect(firstValue('description: 1e5', 'description')?.value).toBe(100000);
    expect(firstValue('description: 12345678901234567890', 'description')?.value).toBe(
      '12345678901234567890',
    );
    expect(firstValue('description: true', 'description')?.value).toBe(true);
    expect(firstValue('description: TRUE', 'description')?.value).toBe(true);
    expect(firstValue('description: false', 'description')?.value).toBe(false);
    expect(firstValue('description: yes', 'description')?.value).toBe('yes');
    expect(firstValue('description: on', 'description')?.value).toBe('on');
    expect(firstValue('description: null', 'description')?.value).toBeNull();
    expect(firstValue('description: Null', 'description')?.value).toBeNull();
    expect(firstValue('description: ~', 'description')?.value).toBeNull();
    expect(firstValue('description:', 'description')?.value).toBeNull();
    expect(firstValue('description: 2026-12-11', 'description')?.value).toBe(1796947200);
    expect(firstValue('description: 2026-12-11T08:30:00Z', 'description')?.value).toBe(1796977800);
    expect(firstValue('description: 2026-12-11 08:30:00', 'description')?.value).toBe(1796977800);
    expect(firstValue('description: 2026-12-11T08:30:00+03:00', 'description')?.value).toBe(
      1796967000,
    );
    expect(firstValue('description: 2026-12-32', 'description')?.value).toBe(false);
    expect(firstValue("description: '2026-12-11'", 'description')?.value).toBe('2026-12-11');
  });

  it('ключи: строки и целые принимаются, остальные – ошибка', () => {
    expect(parseYaml('5: x').document.root.kind).toBe('mapping');
    const res = parseYaml('true: x');
    expect(res.errors.length).toBe(1);
    expect(res.errors[0].message).toContain('Non-string keys are not supported');
    const res2 = parseYaml('1.5: x');
    expect(res2.errors[0].message).toContain('Numeric keys are not supported');
  });
});

describe('блок-скаляры и trimEmptyLine', () => {
  it('literal: один завершающий перевод строки убран (как в PHP-reader)', () => {
    expect(firstValue('a: |\n  line1\n  line2\n', 'a')?.value).toBe('line1\nline2');
    expect(firstValue('a: |\n  line1\n', 'a')?.value).toBe('line1');
    expect(firstValue('a: |-\n  x\n\n', 'a')?.value).toBe('x');
    expect(firstValue('a: |+\n  x\n\n', 'a')?.value).toBe('x\n');
    expect(firstValue('a: |\n  x\n\n  y\n', 'a')?.value).toBe('x\n\ny');
    expect(firstValue('a: |\n', 'a')?.value).toBe('');
    expect(firstValue('a: |-\n  x', 'a')?.value).toBe('x');
  });

  it('folded', () => {
    expect(firstValue('a: >\n  x\n  y\n', 'a')?.value).toBe('x y');
    expect(firstValue('a: >-\n  x\n\n', 'a')?.value).toBe('x');
    expect(firstValue('a: >\n  x\n\n  y\n', 'a')?.value).toBe('x\ny');
    expect(firstValue('a: >\n  x\n   ind\n  y\n', 'a')?.value).toBe('x\n ind\ny');
  });

  it('кавычки', () => {
    expect(firstValue("a: 'x''y'", 'a')?.value).toBe("x'y");
    expect(firstValue('a: "x\\ty"', 'a')?.value).toBe('x\ty');
    expect(firstValue('a: "x\\Ny"', 'a')?.value).toBe('x\u0085y');
    expect(firstValue("a: ''", 'a')?.value).toBe('');
    expect(firstValue('a: "b c"', 'a')?.value).toBe('b c');
    expect(firstValue("a: 'multi\n line'", 'a')?.value).toBe('multi line');
    expect(firstValue('a: "x\n  y"', 'a')?.value).toBe('x y');
  });

  it('стиль узла и ranges', () => {
    const text = 'a: \'q\'\nb: "d"\nc: plain\nd: |\n  x\n';
    _currentText = text;
    const res = parseYaml(text);
    expect(res.errors).toEqual([]);
    const root = res.document.root;
    expect(root.kind).toBe('mapping');
    if (root.kind !== 'mapping') return;
    expect(
      root.entries.map((e) => e.value.kind === 'scalar' && (e.value as AstScalarNode).style),
    ).toEqual(['single', 'double', 'plain', 'literal']);
    const e0 = root.entries[0];
    expect(res.document.range.start).toBe(0);
    expect(_rangeText(e0.keyRange!)).toBe('a');
    expect(_rangeText(e0.valueRange!)).toBe("'q'");
    if (e0.value.kind === 'scalar' && e0.value.valueRange) {
      expect(_rangeText(e0.value.valueRange)).toBe('q');
    }
    const e3 = root.entries[3];
    expect(e3.value.kind).toBe('scalar');
    if (e3.value.kind === 'scalar' && e3.value.valueRange) {
      expect(_rangeText(e3.value.valueRange)).toBe('x\n');
    }
  });
});
let _currentText = '';
function _rangeText(range: { start: number; end: number }): string {
  return _currentText.slice(range.start, range.end);
}

describe('частичное дерево на недописанном тексте', () => {
  const sample = readFileSync(join(CORPUS, '8.2', 'src', 'template_app_docker.yaml'), 'utf8');

  function innerKeys(node: AstNode): [string, Comparable][] | null {
    if (node.kind !== 'mapping' || node.entries.length === 0) return null;
    const first = node.entries[0];
    if (first.key.value !== 'zabbix_export' || first.value.kind !== 'mapping') return null;
    return first.value.entries.map((e) => [String(e.key.value), cmp(e.value)]);
  }

  it('префиксы не бросают исключение и сохраняют разобранные части', () => {
    const full = parseYaml(sample);
    expect(full.errors).toEqual([]);
    const fullKeys = innerKeys(full.document.root);
    expect(fullKeys).not.toBeNull();
    const cuts: number[] = [];
    for (let i = 0; i < sample.length; i++) if (sample[i] === '\n' && i % 7 === 3) cuts.push(i);
    expect(cuts.length).toBeGreaterThan(50);
    for (const p of cuts) {
      const res = parseYaml(sample.slice(0, p));
      expect(res.document.kind, `cut ${p}`).toBe('document');
      const keys = innerKeys(res.document.root);
      if (!keys) continue;
      expect(keys.length, `cut ${p}`).toBeLessThanOrEqual(fullKeys!.length);
      for (let i = 0; i < keys.length - 1; i++) {
        expect(keys[i][0], `cut ${p} key ${i}`).toBe(fullKeys![i][0]);
        expect(keys[i][1], `cut ${p} value ${i}`).toEqual(fullKeys![i][1]);
      }
    }
  });

  it('префикс multi-key документа сохраняет завершённые записи', () => {
    const doc =
      "zabbix_export:\n  version: '6.0'\n  date: 'x'\n  groups:\n    - name: A\n    - name: B\n  templates: []\nafter: 1\n";
    const full = parseYaml(doc);
    expect(full.errors).toEqual([]);
    const cut = doc.indexOf('- name: B');
    const res = parseYaml(doc.slice(0, cut));
    const root = res.document.root;
    expect(root.kind).toBe('mapping');
    if (root.kind !== 'mapping') return;
    expect(root.entries.map((e) => e.key.value)).toEqual(['zabbix_export']);
    const ze = root.entries[0].value;
    expect(ze.kind).toBe('mapping');
    if (ze.kind !== 'mapping') return;
    expect(ze.entries.map((e) => e.key.value)).toEqual(['version', 'date', 'groups']);
    expect(cmp(ze.entries[0].value)).toEqual(['s', '6.0']);
    const groups = ze.entries[2].value;
    expect(groups.kind).toBe('sequence');
    if (groups.kind === 'sequence') expect(groups.items.length).toBe(1);
  });

  it('оборванный поток даёт частичный узел и ошибку', () => {
    _currentText = 'a: [1, 2';
    const res = parseYaml(_currentText);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(cmp(res.document)).toEqual([
      'obj',
      [
        [
          ['s', 'a'],
          [
            'arr',
            [
              ['num', 1],
              ['num', 2],
            ],
          ],
        ],
      ],
    ]);
    _currentText = 'a: {b: 1';
    const res2 = parseYaml(_currentText);
    expect(res2.errors.length).toBeGreaterThan(0);
    expect(cmp(res2.document)).toEqual([
      'obj',
      [
        [
          ['s', 'a'],
          [
            'obj',
            [
              [
                ['s', 'b'],
                ['num', 1],
              ],
            ],
          ],
        ],
      ],
    ]);
  });

  it('оборванная кавычка даёт значение и ошибку', () => {
    _currentText = "a: 'unclosed";
    const res = parseYaml(_currentText);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(cmp(res.document)).toEqual([
      'obj',
      [
        [
          ['s', 'a'],
          ['s', 'unclosed'],
        ],
      ],
    ]);
  });

  it('дубликат ключа – ошибка, дерево сохранено', () => {
    const res = parseYaml('a: 1\na: 2\nb: 3');
    expect(res.errors.some((e) => e.message.includes('Duplicate key'))).toBe(true);
    if (res.document.root.kind === 'mapping') {
      expect(res.document.root.entries.length).toBe(3);
    }
  });

  it('битые строки в середине документа не мешают остальным', () => {
    const res = parseYaml('a: 1\n\tb: 2\nc: 3');
    expect(res.errors.some((e) => e.message.includes('tabs'))).toBe(true);
    if (res.document.root.kind === 'mapping') {
      const keys = res.document.root.entries.map((e) => e.key.value);
      expect(keys).toEqual(['a', 'c']);
    }
  });
});

describe('структура AST', () => {
  it('родители и диапазоны согласованы', () => {
    _currentText = "zabbix_export:\n  version: '6.0'\n  groups:\n    - uuid: abc\n";
    const res = parseYaml(_currentText);
    expect(res.errors).toEqual([]);
    const root = res.document.root;
    expect(root.parent).toBe(res.document);
    expect(root.kind).toBe('mapping');
    if (root.kind !== 'mapping') return;
    const top = root.entries[0];
    expect(top.key.value).toBe('zabbix_export');
    expect(top.keyRange).not.toBeNull();
    expect(_rangeText(top.range)).toBe(
      "zabbix_export:\n  version: '6.0'\n  groups:\n    - uuid: abc",
    );
    const inner = top.value;
    expect(inner.kind).toBe('mapping');
    if (inner.kind !== 'mapping') return;
    expect(_rangeText(inner.entries[0].value.range)).toBe("'6.0'");
    const seq = inner.entries[1].value;
    expect(seq.kind).toBe('sequence');
    if (seq.kind !== 'sequence') return;
    expect(seq.style).toBe('block');
    expect(_rangeText(seq.items[0].range)).toBe('uuid: abc');
  });
});
