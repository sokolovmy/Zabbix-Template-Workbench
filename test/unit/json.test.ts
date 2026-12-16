import { describe, expect, it } from 'vitest';
import type {
  AstEntryNode,
  AstMappingNode,
  AstNode,
  AstScalarNode,
  AstSequenceNode,
} from '../../docs/contracts/ast';
import { parseJson } from '../../src/core/parse/json';
import { valueFromAst } from '../../src/core/rules/ast';

function root(text: string): AstNode {
  return parseJson(text).document.root;
}

function asMapping(node: AstNode): AstMappingNode {
  expect(node.kind).toBe('mapping');
  return node as AstMappingNode;
}

function asSequence(node: AstNode): AstSequenceNode {
  expect(node.kind).toBe('sequence');
  return node as AstSequenceNode;
}

function asScalar(node: AstNode): AstScalarNode {
  expect(node.kind).toBe('scalar');
  return node as AstScalarNode;
}

describe('JSON AST: стили и ranges', () => {
  it('object → mapping (flow), запись с ключом-строкой и значением', () => {
    const text = '{"a":1}';
    const r = parseJson(text);
    expect(r.errors).toEqual([]);
    const doc = r.document;
    expect(doc.kind).toBe('document');
    expect(doc.range).toEqual({ start: 0, end: text.length });
    expect(doc.parent).toBeNull();

    const map = asMapping(doc.root);
    expect(map.parent).toBe(doc);
    expect(map.style).toBe('flow');
    expect(map.range).toEqual({ start: 0, end: 7 });
    expect(map.valueRange).toBeNull();

    expect(map.entries).toHaveLength(1);
    const entry = map.entries[0] as AstEntryNode;
    expect(entry.kind).toBe('entry');
    expect(entry.style).toBe('flow');
    expect(entry.parent).toBe(map);
    // ключ "a" = [1,4), значение 1 = [5,6), запись = [1,6)
    expect(entry.keyRange).toEqual({ start: 1, end: 4 });
    expect(entry.range).toEqual({ start: 1, end: 6 });
    expect(entry.valueRange).toEqual({ start: 5, end: 6 });

    const key = asScalar(entry.key);
    expect(key.parent).toBe(entry);
    expect(key.style).toBe('double');
    expect(key.value).toBe('a');
    expect(key.range).toEqual({ start: 1, end: 4 });
    expect(key.valueRange).toEqual({ start: 2, end: 3 }); // контент внутри кавычек

    const value = asScalar(entry.value);
    expect(value.parent).toBe(entry);
    expect(value.style).toBe('plain');
    expect(value.value).toBe(1);
    expect(value.range).toEqual({ start: 5, end: 6 });
    expect(value.valueRange).toEqual({ start: 5, end: 6 }); // plain: valueRange == range
  });

  it('array → sequence (flow) со скалярами', () => {
    const text = '[true,null,2.5,"s"]';
    const r = parseJson(text);
    expect(r.errors).toEqual([]);
    const seq = asSequence(r.document.root);
    expect(seq.parent).toBe(r.document);
    expect(seq.style).toBe('flow');
    expect(seq.range).toEqual({ start: 0, end: text.length });
    expect(seq.items).toHaveLength(4);

    const [b, n, num, str] = seq.items.map(asScalar);
    expect(b.value).toBe(true);
    expect(b.style).toBe('plain');
    expect(n.value).toBeNull();
    expect(n.style).toBe('plain');
    expect(num.value).toBe(2.5);
    expect(num.style).toBe('plain');
    expect(str.value).toBe('s');
    expect(str.style).toBe('double');
    expect(str.valueRange).toEqual({ start: 16, end: 17 }); // контент внутри кавычек
    for (const item of seq.items) expect(item.parent).toBe(seq);
  });

  it('вложенность: mapping → entry → mapping → entry → sequence', () => {
    const r = parseJson('{"a":{"b":[1]}}');
    expect(r.errors).toEqual([]);
    const top = asMapping(r.document.root);
    const outerEntry = top.entries[0] as AstEntryNode;
    const inner = asMapping(outerEntry.value);
    expect(inner.style).toBe('flow');
    const innerEntry = inner.entries[0] as AstEntryNode;
    const seq = asSequence(innerEntry.value);
    expect(seq.style).toBe('flow');
    expect(asScalar(seq.items[0]).value).toBe(1);
    // parent-цепочка целая
    expect(outerEntry.value.parent).toBe(outerEntry);
    expect(innerEntry.value.parent).toBe(innerEntry);
    expect(seq.items[0].parent).toBe(seq);
  });

  it('строковое значение: valueRange – контент без кавычек, экранирование decode', () => {
    const r = parseJson('{"k":"a\\nb"}');
    expect(r.errors).toEqual([]);
    const entry = asMapping(r.document.root).entries[0] as AstEntryNode;
    const value = asScalar(entry.value);
    expect(value.value).toBe('a\nb'); // \n декодирован
    expect(value.style).toBe('double');
    // range покрывает "a\nb" с кавычками [5,11), valueRange – контент [6,10)
    expect(value.range).toEqual({ start: 5, end: 11 });
    expect(value.valueRange).toEqual({ start: 6, end: 10 });
  });
});

describe('JSON AST: скаляры верхнего уровня', () => {
  it('число → root scalar (plain), без ошибок', () => {
    const r = parseJson('5');
    expect(r.errors).toEqual([]);
    const s = asScalar(r.document.root);
    expect(s.style).toBe('plain');
    expect(s.value).toBe(5);
    expect(s.parent).toBe(r.document);
  });

  it('строка → root scalar (double)', () => {
    const s = asScalar(root('"str"'));
    expect(s.style).toBe('double');
    expect(s.value).toBe('str');
  });

  it('boolean → root scalar (plain)', () => {
    const s = asScalar(root('true'));
    expect(s.style).toBe('plain');
    expect(s.value).toBe(true);
  });
});

describe('JSON AST: ключи', () => {
  it('порядок ключей – порядок исходного текста (числовые и строковые)', () => {
    const map = asMapping(root('{"b":1,"0":2,"a":3}'));
    expect(map.entries.map((e) => String(e.key.value))).toEqual(['b', '0', 'a']);
  });

  it('дубликаты ключей – не ошибка; valueFromAst: значение последнего', () => {
    const r = parseJson('{"a":1,"b":2,"a":3}');
    expect(r.errors).toEqual([]);
    const map = asMapping(r.document.root);
    expect(map.entries).toHaveLength(3); // AST хранит обе записи
    const value = valueFromAst(r.document);
    expect(value.kind).toBe('map');
    if (value.kind === 'map') {
      expect(value.keys).toEqual(['a', 'b']); // позиция первая
      const a = value.entries.get('a');
      expect(a && a.kind === 'scalar' ? a.value : null).toBe(3); // значение последнее
    }
  });

  it('числовой ключ – строковый скаляр (double)', () => {
    const entry = asMapping(root('{"0":"x"}')).entries[0] as AstEntryNode;
    const key = asScalar(entry.key);
    expect(key.value).toBe('0');
    expect(key.style).toBe('double');
  });
});

describe('JSON ошибки парсера (acceptance-класс PHP-читалки)', () => {
  it('пустой текст → ошибка + implicit null root', () => {
    const r = parseJson('');
    expect(r.errors.length).toBeGreaterThan(0);
    const s = asScalar(r.document.root);
    expect(s.implicit).toBe(true);
    expect(s.value).toBeNull();
    expect(s.range).toEqual({ start: 0, end: 0 });
  });

  it('пробелы → ошибка', () => {
    expect(parseJson('   ').errors.length).toBeGreaterThan(0);
  });

  it('верхний уровень null → ошибка (читалка бросает)', () => {
    const r = parseJson('null');
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0].message).toMatch(/null/);
  });

  it('null как значение – не ошибка', () => {
    expect(parseJson('{"a":null}').errors).toEqual([]);
  });

  it('комментарии → ошибка (строгий режим)', () => {
    for (const t of ['// c', '{} // c', '/* c */{}']) {
      expect(parseJson(t).errors.length, t).toBeGreaterThan(0);
    }
  });

  it('trailing comma → ошибка', () => {
    for (const t of ['[1,2,]', '{"a":1,}']) {
      expect(parseJson(t).errors.length, t).toBeGreaterThan(0);
    }
  });

  it('BOM → ошибка', () => {
    expect(parseJson('\uFEFF{}').errors.length).toBeGreaterThan(0);
  });

  it('лишний контент после значения → ошибка', () => {
    for (const t of ['{}{}', '{} x', '[1] [2]']) {
      expect(parseJson(t).errors.length, t).toBeGreaterThan(0);
    }
  });

  it('битые числа → ошибка', () => {
    for (const t of ['{"a":01}', '{"a":+1}', '{"a":.5}', '{"a":1.}', '{"a":1e}', '{"a":NaN}']) {
      expect(parseJson(t).errors.length, t).toBeGreaterThan(0);
    }
  });

  it('невалидный escape → ошибка', () => {
    for (const t of ['{"a":"\\x41"}', '{"a":"\\q"}']) {
      expect(parseJson(t).errors.length, t).toBeGreaterThan(0);
    }
  });

  it('одиночный суррогат → ошибка; пара суррогатов – нет', () => {
    expect(parseJson('{"a":"\\ud800"}').errors.length).toBeGreaterThan(0);
    expect(parseJson('{"a":"\\udc00"}').errors.length).toBeGreaterThan(0);
    expect(parseJson('{"a":"\\ud83d\\ude00"}').errors).toEqual([]);
    // ключ с одиночным суррогатом – тоже ошибка
    expect(parseJson('{"\\ud800":1}').errors.length).toBeGreaterThan(0);
  });

  it('незакрытая строка → ошибка + частичное дерево', () => {
    const r = parseJson('{"a":"unterminated}');
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.document.root.kind).toBe('mapping'); // дерево достроено частично
  });

  it('пропущенное значение → implicit null в записи', () => {
    const r = parseJson('{"a":}');
    expect(r.errors.length).toBeGreaterThan(0);
    const entry = asMapping(r.document.root).entries[0] as AstEntryNode;
    const value = asScalar(entry.value);
    expect(value.implicit).toBe(true);
    expect(value.value).toBeNull();
    expect(entry.valueRange).toBeNull();
  });
});

describe('JSON: лимит вложенности (PHP 511)', () => {
  it('глубина 511 – без ошибок', () => {
    const text = '['.repeat(511) + '1' + ']'.repeat(511);
    const r = parseJson(text);
    expect(r.errors).toEqual([]);
    expect(r.document.root.kind).toBe('sequence');
  });

  it('глубина 512 – ошибка на позиции 512-й скобки', () => {
    const text = '['.repeat(512) + '1' + ']'.repeat(512);
    const r = parseJson(text);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0].message).toBe('Maximum stack depth exceeded');
    expect(r.errors[0].range).toEqual({ start: 511, end: 512 });
    expect(r.errors[0].line).toBe(1);
  });

  it('экстремальная глубина не роняет парсер (stack overflow guard)', () => {
    const text = '['.repeat(50000) + '1' + ']'.repeat(50000);
    let r;
    expect(() => {
      r = parseJson(text);
    }).not.toThrow();
    expect(r!.errors.length).toBeGreaterThan(0);
  });
});
