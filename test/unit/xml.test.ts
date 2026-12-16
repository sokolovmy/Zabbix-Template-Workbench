import { describe, expect, it } from 'vitest';
import type {
  AstDocumentNode,
  AstEntryNode,
  AstMappingNode,
  AstNode,
  AstScalarNode,
} from '../../docs/contracts/ast';
import { parseXml } from '../../src/core/parse/xml';

function doc(text: string): AstDocumentNode {
  const res = parseXml(text);
  expect(
    res.errors.map((e) => e.message),
    text,
  ).toEqual([]);
  expect(res.document.kind).toBe('document');
  return res.document;
}

/** Корневой mapping документа (один entry – корневой тег). */
function rootMap(d: AstDocumentNode): AstMappingNode {
  expect(d.root.kind).toBe('mapping');
  return d.root as AstMappingNode;
}

function rootEntry(d: AstDocumentNode): AstEntryNode {
  const map = rootMap(d);
  expect(map.entries.length, 'one root entry').toBe(1);
  return map.entries[0];
}

function entry(map: AstMappingNode, key: string): AstEntryNode {
  const e = map.entries.find((x) => String(x.key.value) === key);
  expect(e, `entry "${key}"`).toBeDefined();
  return e as AstEntryNode;
}

function asMap(node: AstNode): AstMappingNode {
  expect(node.kind, 'mapping').toBe('mapping');
  return node as AstMappingNode;
}

function asScalar(node: AstNode): AstScalarNode {
  expect(node.kind, 'scalar').toBe('scalar');
  return node as AstScalarNode;
}

/** Ключи mapping в порядке объявления. */
function keys(map: AstMappingNode): string[] {
  return map.entries.map((e) => String(e.key.value));
}

function checkParents(node: AstNode): void {
  switch (node.kind) {
    case 'document':
      expect(node.parent).toBeNull();
      checkParents(node.root);
      break;
    case 'mapping':
      for (const e of node.entries) {
        expect(e.parent).toBe(node);
        checkParents(e);
      }
      break;
    case 'entry':
      expect(node.key.parent).toBe(node);
      expect(node.value.parent).toBe(node);
      checkParents(node.key);
      checkParents(node.value);
      break;
    case 'scalar':
      break;
    case 'sequence':
      for (const it of node.items) {
        expect(it.parent).toBe(node);
        checkParents(it);
      }
      break;
  }
}

describe('XML парсер: структура', () => {
  it('корень – mapping с одним entry', () => {
    const d = doc('<a>1</a>');
    const e = rootEntry(d);
    expect(String(e.key.value)).toBe('a');
    expect(asScalar(e.value).value).toBe('1');
  });

  it('пустой тег и self-closing – скаляр ""', () => {
    expect(asScalar(rootEntry(doc('<a></a>')).value).value).toBe('');
    expect(asScalar(rootEntry(doc('<a/>')).value).value).toBe('');
    expect(asScalar(rootEntry(doc('<a>   </a>')).value).value).toBe('');
    expect(asScalar(rootEntry(doc('<a>\n</a>')).value).value).toBe('');
  });

  it('вложенность', () => {
    const d = doc('<a><b><c>1</c></b></a>');
    const c = entry(asMap(entry(rootMap(d), 'a').value as AstNode), 'b');
    // b -> mapping -> c
    const bMap = asMap(c.value as AstNode);
    const cEntry = entry(bMap, 'c');
    expect(asScalar(cEntry.value).value).toBe('1');
  });

  it('повторные теги: суффикс = число ключей родителя', () => {
    const d = doc('<a><b>1</b><b>2</b><b>3</b></a>');
    expect(keys(asMap(entry(rootMap(d), 'a').value as AstNode))).toEqual(['b', 'b1', 'b2']);
  });

  it('суффикс зависит от общего числа ключей (чередование)', () => {
    const d = doc('<a><b>1</b><c>2</c><b>3</b></a>');
    expect(keys(asMap(entry(rootMap(d), 'a').value as AstNode))).toEqual(['b', 'c', 'b2']);
  });

  it('атрибуты – дочерние узлы', () => {
    const d = doc('<a x="1"><b>2</b></a>');
    const map = asMap(entry(rootMap(d), 'a').value as AstNode);
    expect(keys(map)).toEqual(['x', 'b']);
    expect(asScalar(entry(map, 'x').value).value).toBe('1');
    expect(asScalar(entry(map, 'b').value).value).toBe('2');
  });

  it('атрибут + ребёнок с коллизией имени', () => {
    const d = doc("<a x='1'><x>2</x></a>");
    expect(keys(asMap(entry(rootMap(d), 'a').value as AstNode))).toEqual(['x', 'x1']);
  });

  it('self-closing с атрибутами', () => {
    const d = doc('<a x="1" y="2"/>');
    const map = asMap(entry(rootMap(d), 'a').value as AstNode);
    expect(keys(map)).toEqual(['x', 'y']);
  });

  it('текст сохраняется с пробелами, сущности декодируются', () => {
    expect(asScalar(rootEntry(doc('<a>  spaced  </a>')).value).value).toBe('  spaced  ');
    expect(asScalar(rootEntry(doc('<a>&amp;&lt;&gt;</a>')).value).value).toBe('&<>');
    expect(asScalar(rootEntry(doc('<a>&#65;&#x42;</a>')).value).value).toBe('AB');
  });

  it('CDATA – как текст', () => {
    expect(asScalar(rootEntry(doc('<a><![CDATA[<x>]]></a>')).value).value).toBe('<x>');
  });

  it('комментарии и PI игнорируются', () => {
    const d = doc('<a><!-- c -->1</a>');
    expect(asScalar(rootEntry(d).value).value).toBe('1');
  });

  it('пробельные текстовые узлы игнорируются между тегами', () => {
    const d = doc('<a>\n  <b>1</b>\n</a>');
    expect(keys(asMap(entry(rootMap(d), 'a').value as AstNode))).toEqual(['b']);
  });

  it('parent-ссылки согласованы', () => {
    checkParents(doc('<a x="1"><b>1</b><b>2</b></a>'));
    checkParents(doc('<a><b><c>1</c></b></a>'));
    checkParents(doc('<a/>'));
  });
});

describe('XML парсер: ranges', () => {
  it('entry покрывает элемент, keyRange – имя тега', () => {
    const text = '<a>5</a>';
    const d = doc(text);
    const e = rootEntry(d);
    expect(e.range).toEqual({ start: 0, end: text.length });
    expect(e.keyRange).toEqual({ start: 1, end: 2 });
    expect(e.valueRange).toEqual({ start: 3, end: 4 });
  });

  it('скаляр текста – range на контент', () => {
    const text = '<a>5</a>';
    const s = asScalar(rootEntry(doc(text)).value);
    expect(s.range).toEqual({ start: 3, end: 4 });
    expect(s.valueRange).toEqual({ start: 3, end: 4 });
    expect(s.style).toBe('plain');
    expect(s.implicit).toBe(false);
  });

  it('container mapping – range содержимого', () => {
    const text = '<a><b>1</b></a>';
    const d = doc(text);
    const aEntry = rootEntry(d);
    const map = asMap(aEntry.value as AstNode);
    // содержимое <a> – между '>' и '</a>'
    expect(map.range).toEqual({ start: 3, end: text.length - 4 });
    const bEntry = entry(map, 'b');
    expect(bEntry.range).toEqual({ start: 3, end: text.length - 4 });
    expect(bEntry.keyRange).toEqual({ start: 4, end: 5 });
  });

  it('document.range – весь текст', () => {
    const text = '<a>1</a>';
    expect(doc(text).range).toEqual({ start: 0, end: text.length });
  });

  it('пустой тег – zero-width range в точке контента', () => {
    const d = doc('<a></a>');
    const e = rootEntry(d);
    expect(e.valueRange).toEqual({ start: 3, end: 3 });
  });
});

describe('XML парсер: ошибки', () => {
  function errs(text: string): string[] {
    return parseXml(text).errors.map((e) => e.message);
  }

  it('пустой ввод', () => {
    expect(errs('')).not.toHaveLength(0);
  });

  it('рассогласованные теги', () => {
    expect(errs('<a></b>')).not.toHaveLength(0);
  });

  it('незакрытый тег', () => {
    expect(errs('<a>1')).not.toHaveLength(0);
  });

  it('лишний контент после корня', () => {
    expect(errs('<a>1</a><b/>')).not.toHaveLength(0);
  });

  it('текст перед корнем', () => {
    expect(errs('x<a>1</a>')).not.toHaveLength(0);
  });

  it('смешанный контент', () => {
    expect(errs('<a>1<b>2</b></a>')).not.toHaveLength(0);
  });

  it('текст при атрибутах', () => {
    expect(errs('<a x="1">t</a>')).not.toHaveLength(0);
  });

  it('ошибки не прерывают построение дерева', () => {
    const res = parseXml('<a><b>1</b><b>2</b></a><c/>');
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.document.kind).toBe('document');
  });
});
