/**
 * H1: юнит-тесты подсветки вложенного кода – карта экранирования
 * (многострочные и экранированные значения), лексеры JS/JSON, сбор токенов
 * по полям (params/expression/recovery_expression/posts/parameters).
 * Синтетические шаблоны; корпус 6.0–8.2 – в `highlight-corpus.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import type { AstNode, AstScalarNode } from '../../docs/contracts/ast';
import type { HighlightToken } from '../../docs/contracts/highlight';
import { parseYaml } from '../../src/core/parse/yaml';
import {
  buildValueOffsets,
  collectSemanticTokens,
  encodeSemanticTokens,
  lexJavaScript,
  lexJson,
} from '../../src/core/highlight';

/** Скаляр по имени ключа entry (первое совпадение). */
function scalarByKey(text: string, key: string): AstScalarNode {
  const { document } = parseYaml(text);
  const found: AstScalarNode[] = [];
  const walk = (n: AstNode): void => {
    if (n.kind === 'entry') {
      if (String(n.key.value) === key && n.value.kind === 'scalar') found.push(n.value);
      walk(n.value);
      return;
    }
    if (n.kind === 'document') walk(n.root);
    else if (n.kind === 'mapping') for (const e of n.entries) walk(e);
    else if (n.kind === 'sequence') for (const i of n.items) walk(i);
  };
  walk(document);
  expect(found.length).toBeGreaterThan(0);
  return found[0];
}

/** Контент символа значения стоит точно на своём символе документа. */
function expectExact(text: string, node: AstScalarNode): void {
  const offsets = buildValueOffsets(text, node);
  expect(offsets).not.toBeNull();
  if (offsets === null || typeof node.value !== 'string') return;
  expect(offsets).toHaveLength(node.value.length + 1);
  const violations: string[] = [];
  for (let k = 0; k < node.value.length; k++) {
    const doc = text[offsets[k]];
    const val = node.value[k];
    // контент – точно; разделители свёртки (' ' и '\n') – на переводах строк;
    // экранированные символы double-кавычек – на начале последовательности
    if (doc === val || doc === '\n' || doc === '\r') continue;
    if (node.style === 'double' && doc === '\\') continue;
    violations.push(
      `k=${k} val=${JSON.stringify(val)} doc=${JSON.stringify(doc)} ctx=${JSON.stringify(node.value.slice(Math.max(0, k - 20), k + 20))}`,
    );
  }
  expect(violations).toEqual([]);
}

const TEMPLATES_HEAD = `zabbix_export:
  version: '8.2'
  templates:
    - template: T
      name: T
`;

describe('карта экранирования (valueMap)', () => {
  it('plain в одну строку – идентичное отображение', () => {
    const text = `zabbix_export:\n  version: '8.2'\n  triggers:\n    - expression: last(/h/k) > 0\n`;
    const node = scalarByKey(text, 'expression');
    const offsets = buildValueOffsets(text, node)!;
    expect(node.valueRange).not.toBeNull();
    for (let k = 0; k < (node.value as string).length; k++) {
      expect(offsets[k]).toBe(node.valueRange!.start + k);
    }
  });

  it('plain многострочный – свёртка строк', () => {
    const text = `zabbix_export:\n  version: '8.2'\n  triggers:\n    - expression: last(/h/k) > 0\n        and last(/h/k2) <> 0\n`;
    const node = scalarByKey(text, 'expression');
    expect(node.value).toBe('last(/h/k) > 0 and last(/h/k2) <> 0');
    expectExact(text, node);
    // символы второй строки значения – на своей физической строке
    const offsets = buildValueOffsets(text, node)!;
    const andPos = (node.value as string).indexOf('and');
    expect(text[offsets[andPos]]).toBe('a');
    expect(text.slice(offsets[andPos], offsets[andPos] + 3)).toBe('and');
  });

  it('single-кавычки с удвоенной кавычкой – экранирование', () => {
    const text = `zabbix_export:\n  version: '8.2'\n  triggers:\n    - expression: 'last(/h/k) > 0 and it''s fine'\n`;
    const node = scalarByKey(text, 'expression');
    expect(node.value).toBe("last(/h/k) > 0 and it's fine");
    expectExact(text, node);
    const offsets = buildValueOffsets(text, node)!;
    const apostrophe = (node.value as string).indexOf("it's");
    // символ ' после it – на первой кавычке пары ''
    expect(text[offsets[apostrophe + 2]]).toBe("'");
  });

  it('double-кавычки с экранированием \\n, \\", \\\\, \\u', () => {
    const text =
      'zabbix_export:\n  version: \'8.2\'\n  triggers:\n    - expression: "a\\nb \\"c\\" \\\\d \\u0436\\n"\n';
    const node = scalarByKey(text, 'expression');
    expect(node.value).toBe('a\nb "c" \\d ж');
    expectExact(text, node);
    const offsets = buildValueOffsets(text, node)!;
    // '\n' (escape) – на обратном слэше своей последовательности
    const nl = (node.value as string).indexOf('\n');
    expect(text[offsets[nl]]).toBe('\\');
    // 'ж' из \u0436 – на обратном слэше
    const zhe = (node.value as string).indexOf('ж');
    expect(text[offsets[zhe]]).toBe('\\');
  });

  it('double-кавычки, значение заканчивается экранированием (readerTrim)', () => {
    const text = 'zabbix_export:\n  version: \'8.2\'\n  triggers:\n    - expression: "foo\\n"\n';
    const node = scalarByKey(text, 'expression');
    expect(node.value).toBe('foo');
    expectExact(text, node);
    const offsets = buildValueOffsets(text, node)!;
    // токен до конца значения покрывает 'foo' целиком, не задевая \n
    expect(text.slice(offsets[0], offsets[3])).toBe('foo');
  });

  it('double-кавычки с \\U-суррогатной парой', () => {
    const text =
      'zabbix_export:\n  version: \'8.2\'\n  triggers:\n    - expression: "emoji \\U0001F600 end"\n';
    const node = scalarByKey(text, 'expression');
    expect(node.value).toBe('emoji \u{1F600} end');
    expectExact(text, node);
    const offsets = buildValueOffsets(text, node)!;
    const emoji = (node.value as string).indexOf('\u{1F600}');
    expect(text[offsets[emoji]]).toBe('\\');
    // оба UTF-16-юнита суррогатной пары – на начале последовательности
    expect(offsets[emoji + 1]).toBe(offsets[emoji]);
  });

  it('literal-блок: многострочный код стоит точно', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: SCRIPT\n          key: k\n          params: |\n            var a = 1;\n            return a;\n`;
    const node = scalarByKey(text, 'params');
    expect(node.style).toBe('literal');
    expect(node.value).toBe('var a = 1;\nreturn a;');
    expectExact(text, node);
    const offsets = buildValueOffsets(text, node)!;
    // 'return' – на своей физической строке
    const ret = (node.value as string).indexOf('return');
    expect(text.slice(offsets[ret], offsets[ret] + 6)).toBe('return');
    const lineOf = (off: number): number => text.slice(0, off).split('\n').length;
    expect(lineOf(offsets[ret])).toBe(lineOf(text.indexOf('return a;')));
  });

  it('literal |- (strip) и |+ (keep)', () => {
    const strip = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: SCRIPT\n          key: k\n          params: |-\n            var a = 1;\n`;
    const stripNode = scalarByKey(strip, 'params');
    expect(stripNode.value).toBe('var a = 1;');
    expectExact(strip, stripNode);

    const keep = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: SCRIPT\n          key: k\n          params: |+\n            var a = 1;\n\n        - name: j\n          type: CALCULATED\n          key: k2\n          params: last(//k)\n`;
    const keepNode = scalarByKey(keep, 'params');
    expect(keepNode.value).toBe('var a = 1;\n');
    expectExact(keep, keepNode);
  });

  it('literal с пустыми строками и хвостовыми пробелами', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: SCRIPT\n          key: k\n          params: |\n            var a = 1;\n\n            return a;   \n`;
    const node = scalarByKey(text, 'params');
    expect(node.value).toBe('var a = 1;\n\nreturn a;   ');
    expectExact(text, node);
    const offsets = buildValueOffsets(text, node)!;
    // хвостовые пробелы – контент literal-блока, стоят точно
    const tail = (node.value as string).length - 3;
    expect(text.slice(offsets[tail], offsets[tail] + 3)).toBe('   ');
  });

  it('literal с явным отступом |2', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: SCRIPT\n          key: k\n          params: |2\n              var a = 1;\n              return a;\n`;
    const node = scalarByKey(text, 'params');
    expect(node.value).toBe('  var a = 1;\n  return a;');
    expectExact(text, node);
  });

  it('folded-блок >', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: CALCULATED\n          key: k\n          params: >\n            last(//k)\n            - last(//k2)\n`;
    const node = scalarByKey(text, 'params');
    expect(node.value).toBe('last(//k) - last(//k2)');
    expectExact(text, node);
    const offsets = buildValueOffsets(text, node)!;
    const minus = (node.value as string).indexOf('-');
    expect(text[offsets[minus]]).toBe('-');
  });

  it('CRLF-документ', () => {
    const text =
      "zabbix_export:\r\n  version: '8.2'\r\n  triggers:\r\n    - expression: last(/h/k) > 0\r\n";
    const node = scalarByKey(text, 'expression');
    expect(node.value).toBe('last(/h/k) > 0');
    expectExact(text, node);
  });

  it('пустое значение и не-строка', () => {
    const text = `zabbix_export:\n  version: '8.2'\n  triggers:\n    - expression: ''\n`;
    const node = scalarByKey(text, 'expression');
    expect(node.value).toBe('');
    expect(buildValueOffsets(text, node)).toEqual([node.valueRange!.end]);

    const numText = `zabbix_export:\n  version: '8.2'\n  triggers:\n    - expression: 5\n`;
    const numNode = scalarByKey(numText, 'expression');
    expect(buildValueOffsets(numText, numNode)).toBeNull();
  });

  it('алиас – значение не воспроизводится, карта null', () => {
    const text = `zabbix_export:\n  version: '8.2'\n  triggers:\n    - expression: &expr last(/h/k) > 0\n    - expression: *expr\n`;
    const { document } = parseYaml(text);
    const scalars: AstScalarNode[] = [];
    const walk = (n: AstNode): void => {
      if (n.kind === 'scalar') scalars.push(n);
      else if (n.kind === 'document') walk(n.root);
      else if (n.kind === 'entry') walk(n.value);
      else if (n.kind === 'mapping') for (const e of n.entries) walk(e.value);
      else if (n.kind === 'sequence') for (const i of n.items) walk(i);
    };
    walk(document);
    // алиас: значение – текст *expr, а не исходное выражение
    const alias = scalars.find(
      (s) => s.valueRange !== null && text.slice(s.valueRange.start, s.valueRange.end) === '*expr',
    );
    expect(alias).toBeDefined();
    expect(alias!.value).toBe('last(/h/k) > 0');
    expect(buildValueOffsets(text, alias!)).toBeNull();
  });
});

describe('лексер JavaScript', () => {
  it('ключевые слова, строки, числа, комментарии', () => {
    const code = 'var a = 1;\n// comment\nreturn "x" + 2.5e3;';
    const tokens = lexJavaScript(code);
    const byKind = (kind: string): string[] =>
      tokens.filter((t) => t.kind === kind).map((t) => code.slice(t.start, t.end));
    expect(byKind('keyword')).toEqual(['var', 'return']);
    expect(byKind('string')).toEqual(['"x"']);
    expect(byKind('number')).toEqual(['1', '2.5e3']);
    expect(byKind('comment')).toEqual(['// comment']);
    expect(byKind('variable')).toContain('a');
  });

  it('вызов функции – function, свойство – variable', () => {
    const code = 'JSON.parse(value); obj.prop;';
    const tokens = lexJavaScript(code);
    const fn = tokens.find((t) => code.slice(t.start, t.end) === 'parse');
    expect(fn?.kind).toBe('function');
    const prop = tokens.find((t) => code.slice(t.start, t.end) === 'prop');
    expect(prop?.kind).toBe('variable');
  });

  it('регулярное выражение после = и деление после идентификатора', () => {
    const re = lexJavaScript('var re = /ab+c/gi;');
    expect(re.find((t) => t.kind === 'regexp')?.kind).toBe('regexp');
    expect(re.map((t) => t.kind)).toContain('regexp');
    const div = lexJavaScript('var x = a / b;');
    expect(div.find((t) => t.kind === 'regexp')).toBeUndefined();
  });

  it('шаблонный literal многострочный', () => {
    const code = 'var s = `line1\nline2`;\nreturn s;';
    const tokens = lexJavaScript(code);
    const tpl = tokens.find((t) => t.kind === 'string');
    expect(code.slice(tpl!.start, tpl!.end)).toBe('`line1\nline2`');
  });

  it('незакрытая строка lasts до конца', () => {
    const code = 'var s = "unclosed';
    const tokens = lexJavaScript(code);
    const str = tokens.find((t) => t.kind === 'string');
    expect(str).toBeDefined();
    expect(code.slice(str!.start, str!.end)).toBe('"unclosed');
  });
});

describe('лексер JSON', () => {
  it('ключи – property, значения – string, числа и константы', () => {
    const code = '{"a": 1, "b": [true, null, 2.5], "c": "x"}';
    const tokens = lexJson(code);
    const byKind = (kind: string): string[] =>
      tokens.filter((t) => t.kind === kind).map((t) => code.slice(t.start, t.end));
    expect(byKind('property')).toEqual(['"a"', '"b"', '"c"']);
    expect(byKind('string')).toEqual(['"x"']);
    expect(byKind('number')).toEqual(['1', '2.5']);
    expect(byKind('keyword')).toEqual(['true', 'null']);
    expect(byKind('operator')).toContain('{');
  });

  it('строка с экранированием', () => {
    const code = '{"a": "x\\"y\\\\z"}';
    const tokens = lexJson(code);
    const str = tokens.find((t) => t.kind === 'string');
    expect(code.slice(str!.start, str!.end)).toBe('"x\\"y\\\\z"');
  });
});

describe('сбор токенов (collectSemanticTokens)', () => {
  it('params SCRIPT – JavaScript в literal-блоке, точные позиции', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: SCRIPT\n          key: k\n          params: |\n            var a = 1;\n            return a;\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    const kw = tokens.filter((t) => t.type === 'keyword');
    expect(kw.map((t) => text.slice(t.start, t.end))).toEqual(['var', 'return']);
    for (const t of kw) {
      expect(t.end).toBeGreaterThan(t.start);
      expect(t.start).toBeGreaterThanOrEqual(0);
      expect(t.end).toBeLessThanOrEqual(text.length);
    }
  });

  it('params BROWSER – JavaScript', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: BROWSER\n          key: k\n          params: 'var a = 1; return a;'\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(
      tokens.filter((t) => t.type === 'keyword').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['var', 'return']);
  });

  it('params CALCULATED – формула: имя функции и оператор', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: CALCULATED\n          key: k\n          params: 'last(//k) - last(//k2)'\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(
      tokens.filter((t) => t.type === 'function').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['last', 'last']);
    expect(
      tokens.filter((t) => t.type === 'operator').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['-']);
  });

  it('препроцессинг JAVASCRIPT – parameters списком', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: ZABBIX_PASSIVE\n          key: k\n          preprocessing:\n            - type: JAVASCRIPT\n              parameters:\n                - |\n                  var a = 1;\n                  return a;\n                - 'JSON.parse(value)'\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(
      tokens.filter((t) => t.type === 'keyword').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['var', 'return']);
    expect(
      tokens.filter((t) => t.type === 'function').map((t) => text.slice(t.start, t.end)),
    ).toContain('parse');
  });

  it('posts при post_type JSON – JSON-токены', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: HTTP_AGENT\n          key: k\n          post_type: JSON\n          posts: |\n            {"a": 1, "b": true}\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(
      tokens.filter((t) => t.type === 'property').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['"a"', '"b"']);
    expect(
      tokens.filter((t) => t.type === 'keyword').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['true']);
    expect(
      tokens.filter((t) => t.type === 'number').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['1']);
  });

  it('posts без post_type JSON не подсвечивается', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: HTTP_AGENT\n          key: k\n          post_type: RAW\n          posts: 'plain body'\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(tokens).toEqual([]);
  });

  it('expression/recovery_expression – новый синтаксис: макросы, операторы', () => {
    const text = `zabbix_export:\n  version: '8.2'\n  triggers:\n    - expression: 'last(/h/k) > {$THRESH} and last(/h/k,#2) <> 0'\n      recovery_expression: 'last(/h/k) <= 2'\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(tokens.filter((t) => t.type === 'macro').map((t) => text.slice(t.start, t.end))).toEqual(
      ['{$THRESH}'],
    );
    expect(
      tokens.filter((t) => t.type === 'function').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['last', 'last', 'last']);
    expect(
      tokens.filter((t) => t.type === 'operator').map((t) => text.slice(t.start, t.end)),
    ).toContain('>');
    expect(
      tokens.filter((t) => t.type === 'number').map((t) => text.slice(t.start, t.end)),
    ).toContain('0');
  });

  it('старый синтаксис ≤5.2: function_macro и формула', () => {
    const text = `zabbix_export:\n  version: '5.0'\n  templates:\n    - template: T\n      name: T\n      items:\n        - name: i\n          type: CALCULATED\n          key: k\n          params: 'last(T:k)'\n      triggers:\n        - expression: '{T:k.last()}>0'\n`;
    const tokens = collectSemanticTokens(text, '5.0');
    expect(
      tokens.filter((t) => t.type === 'function').map((t) => text.slice(t.start, t.end)),
    ).toEqual(['last', 'last']);
    expect(
      tokens.filter((t) => t.type === 'variable').map((t) => text.slice(t.start, t.end)),
    ).toContain('k');
  });

  it('выражение в зависимостях триггера подсвечивается', () => {
    const text = `zabbix_export:\n  version: '8.2'\n  triggers:\n    - expression: 'last(/h/k) > 0'\n      dependencies:\n        - expression: 'last(/h/k2) > 0'\n          recovery_expression: 'last(/h/k2) <= 0'\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(tokens.filter((t) => t.type === 'function').length).toBe(3);
  });

  it('expression внутри global_regex – не выражение триггера', () => {
    const text = `zabbix_export:\n  version: '8.2'\n  global_regexes:\n    - name: rx\n      expressions:\n        - type: MATCHES_REGEX\n          expression: 'last(/h/k) > 0'\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(tokens).toEqual([]);
  });

  it('не-Zabbix YAML – нет токенов', () => {
    const text = `foo:\n  bar: baz\n  params: 'var a = 1;'\n`;
    expect(collectSemanticTokens(text, '8.2')).toEqual([]);
  });

  it('токены отсортированы и не пересекаются', () => {
    const text = `${TEMPLATES_HEAD}      items:\n        - name: i\n          type: SCRIPT\n          key: k\n          params: |\n            var a = 1;\n            return a;\n      triggers:\n        - expression: 'last(/h/k) > 0'\n`;
    const tokens = collectSemanticTokens(text, '8.2');
    expect(tokens.length).toBeGreaterThan(0);
    for (let i = 1; i < tokens.length; i++) {
      expect(tokens[i].start).toBeGreaterThanOrEqual(tokens[i - 1].end);
    }
  });
});

describe('кодирование SemanticTokens', () => {
  const types = ['string', 'number', 'keyword', 'operator'] as const;

  it('однострочные токены – дельты', () => {
    const text = 'ab cd ef';
    const tokens: HighlightToken[] = [
      { start: 0, end: 2, type: 'string' },
      { start: 3, end: 5, type: 'number' },
    ];
    const data = encodeSemanticTokens(text, tokens, types);
    // [deltaLine, deltaChar, length, tokenType, tokenModifiers] на сегмент
    expect(Array.from(data)).toEqual([0, 0, 2, 0, 0, 0, 3, 2, 1, 0]);
  });

  it('многострочный токен – сегменты строк', () => {
    const text = 'ab\ncd\nef';
    const tokens: HighlightToken[] = [{ start: 1, end: 8, type: 'string' }];
    const data = encodeSemanticTokens(text, tokens, types);
    // строка 0: 'b' (1 символ); строка 1: 'cd'; строка 2: 'ef'
    expect(Array.from(data)).toEqual([0, 1, 1, 0, 0, 1, 0, 2, 0, 0, 1, 0, 2, 0, 0]);
  });

  it('перевод строки не входит в сегмент', () => {
    const text = 'ab\ncd';
    const tokens: HighlightToken[] = [{ start: 0, end: 5, type: 'string' }];
    const data = encodeSemanticTokens(text, tokens, types);
    expect(Array.from(data)).toEqual([0, 0, 2, 0, 0, 1, 0, 2, 0, 0]);
  });
});
