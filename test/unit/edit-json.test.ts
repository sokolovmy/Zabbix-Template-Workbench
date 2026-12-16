import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstNode } from '../../docs/contracts/ast';
import type { Rule, ValueMapNode } from '../../docs/contracts/diagnostics';
import { XML } from '../../docs/contracts/diagnostics';
import type { EditOp, EditPath, EditValue } from '../../docs/contracts/edit';
import { applyEdits } from '../../src/core/edit';
import { parseJson } from '../../src/core/parse/json';
import { valueFromAst } from '../../src/core/rules/ast';
import { validateRules } from '../../src/core/rules/engine';
import { schemaHooks } from '../../src/core/schema/hooks';

const SCHEMAS = join(process.cwd(), 'schemas');
const FIXTURE = join(process.cwd(), 'test', 'fixtures', 'json', 'template_app_docker_7.0.json');

const docker = readFileSync(FIXTURE, 'utf8');

const TPL0 = ['zabbix_export', 'templates', 0] as const;
const ITEM0 = [...TPL0, 'items', 0] as const;

const set = (path: EditPath, value: EditValue): EditOp => ({ kind: 'set', path, value });
const remove = (path: EditPath): EditOp => ({ kind: 'remove', path });

function apply(text: string, ops: EditOp[], withSchema = true) {
  return applyEdits(text, ops, withSchema ? { schemasDir: SCHEMAS } : {});
}

const schemaCache = new Map<string, Rule>();
function rootRule(version: string): Rule {
  let schema = schemaCache.get(version);
  if (!schema) {
    schema = JSON.parse(readFileSync(join(SCHEMAS, `${version}.json`), 'utf8')) as Rule;
    schemaCache.set(version, schema);
  }
  return {
    type: XML.ARRAY,
    rules: { zabbix_export: { ...schema, type: schema.type | XML.REQUIRED } },
  };
}

/** Ошибки валидатора (эталон V1/V2/V3) – только severity=error. */
function validatorErrors(text: string): string[] {
  const { document, errors } = parseJson(text);
  if (errors.length > 0) return errors.map((e) => e.message);
  const value = valueFromAst(document);
  if (value.kind !== 'map') return ['not-a-map'];
  const zbx = (value as ValueMapNode).entries.get('zabbix_export');
  if (!zbx || zbx.kind !== 'map') return ['no-zabbix_export'];
  const v = (zbx as ValueMapNode).entries.get('version');
  const version = v && v.kind === 'scalar' ? String(v.value) : null;
  if (!version) return ['no-version'];
  const r = validateRules(rootRule(version), value, '/', {
    format: 'json',
    strict: true,
    preview: true,
    hooks: schemaHooks(version),
  });
  return r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);
}

/** Скалярное значение по пути через AST. */
function valueAt(text: string, path: EditPath): EditValue | undefined {
  const { document } = parseJson(text);
  let node: AstNode = document.root;
  for (const seg of path) {
    if (node.kind === 'mapping') {
      const e = node.entries.find((en) => String(en.key.value) === seg);
      if (!e) return undefined;
      node = e.value;
    } else if (node.kind === 'sequence') {
      if (typeof seg !== 'number' || seg >= node.items.length) return undefined;
      node = node.items[seg];
    } else {
      return undefined;
    }
  }
  return node.kind === 'scalar' ? node.value : undefined;
}

describe('W2/JSON: изменение значения', () => {
  it('меняет строку, экранируя " \\ и управляющие', () => {
    const r = apply('{"a": "old"}', [set(['a'], 'x"y\\z\nw')], false);
    expect(r.skipped).toEqual([]);
    expect(r.text).toBe('{"a": "x\\"y\\\\z\\nw"}');
    expect(valueAt(r.text, ['a'])).toBe('x"y\\z\nw');
  });

  it('round-trip: экранирование декодируется и кодируется обратно байт в байт', () => {
    const text = '{"a": "q\\"q\\\\n"}';
    const r = apply(text, [set(['a'], 'q"q\\n')], false);
    expect(r.replacements).toEqual([]);
    expect(r.text).toBe(text);
  });

  it('меняет строку на число и число на строку (смена типа – скаляр целиком)', () => {
    const r1 = apply('{"a": "0"}', [set(['a'], 0)], false);
    expect(r1.text).toBe('{"a": 0}');
    const r2 = apply('{"a": 0}', [set(['a'], '0')], false);
    expect(r2.text).toBe('{"a": "0"}');
  });

  it('boolean/null записываются литералами JSON', () => {
    expect(apply('{"a": 1}', [set(['a'], true)], false).text).toBe('{"a": true}');
    expect(apply('{"a": 1}', [set(['a'], null)], false).text).toBe('{"a": null}');
  });

  it('равенство текущему значению – no-op (даже при unusual escape)', () => {
    const r = apply('{"a": "\\u0041"}', [set(['a'], 'A')], false);
    expect(r.replacements).toEqual([]);
    expect(r.text).toBe('{"a": "\\u0041"}');
  });

  it('меняет значение на фикстуре, сохраняя остальное байт в байт', () => {
    const r = apply(docker, [set([...TPL0, 'name'], 'Renamed')]);
    expect(r.skipped).toEqual([]);
    expect(r.replacements).toHaveLength(1);
    const rep = r.replacements[0];
    expect(r.text).toBe(
      docker.slice(0, rep.range.start) + rep.newText + docker.slice(rep.range.end),
    );
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('round-trip имени на фикстуре возвращает файл побайтно', () => {
    const r1 = apply(docker, [set([...TPL0, 'name'], 'Renamed')]);
    const r2 = apply(r1.text, [set([...TPL0, 'name'], 'Docker by Zabbix agent 2')]);
    expect(r2.text).toBe(docker);
  });

  it('контейнерное значение сериализуется pretty (многострочно)', () => {
    const r = apply('{\n    "a": "flat"\n}', [set(['a'], [{ tag: 'x' }])], false);
    expect(r.text).toBe('{\n    "a": [\n        {\n            "tag": "x"\n        }\n    ]\n}');
  });

  it('инлайновый документ – компактная сериализация контейнера', () => {
    const r = apply('{"a": "flat"}', [set(['a'], [{ tag: 'x' }])], false);
    // компактный вид json_encode: без пробелов после `:` и запятых
    expect(r.text).toBe('{"a": [{"tag":"x"}]}');
  });
});

describe('W2/JSON: добавление', () => {
  it('ставит новый ключ в порядок экспорта Zabbix (history между delay и value_type)', () => {
    const r = apply(docker, [set([...ITEM0, 'history'], '7d')]);
    expect(r.skipped).toEqual([]);
    const h = r.text.indexOf('"history"');
    const d = r.text.indexOf('"delay"');
    const v = r.text.indexOf('"value_type"');
    expect(d).toBeLessThan(h);
    expect(h).toBeLessThan(v);
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('вставка перед якорем – с запятой и отступом (порядок схемы)', () => {
    // snmp_oid в порядке схемы между type и key; якорь – key.
    const r = apply(docker, [set([...ITEM0, 'snmp_oid'], '1.2.3')]);
    expect(r.skipped).toEqual([]);
    const s = r.text.indexOf('"snmp_oid"');
    const t = r.text.indexOf('"type"', r.text.indexOf('"name"'));
    const k = r.text.indexOf('"key"');
    expect(t).toBeLessThan(s);
    expect(s).toBeLessThan(k);
    expect(r.text).toContain('"snmp_oid": "1.2.3",');
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('вставка в конец – запятая после последнего значения', () => {
    const text = '{\n    "a": 1,\n    "b": 2\n}';
    const r = apply(text, [set(['zz'], 9)], false);
    expect(r.text).toBe('{\n    "a": 1,\n    "b": 2,\n    "zz": 9\n}');
  });

  it('пустой объект – вставка внутрь (многострочно, если `{` с начала строки)', () => {
    const pretty = '{\n    "a": {}\n}';
    const r1 = apply(pretty, [set(['a', 'b'], 1)], false);
    expect(r1.text).toBe('{\n    "a": {\n        "b": 1\n    }\n}');
    const inline = '{"a": {}}';
    const r2 = apply(inline, [set(['a', 'b'], 1)], false);
    expect(r2.text).toBe('{"a": { "b": 1 }}');
  });

  it('элемент в конец массива – запятая после последнего', () => {
    const text = '{\n    "arr": [\n        1,\n        2\n    ]\n}';
    const r = apply(text, [set(['arr', 2], 3)], false);
    expect(r.text).toBe('{\n    "arr": [\n        1,\n        2,\n        3\n    ]\n}');
  });

  it('пустой массив – вставка элемента', () => {
    const r = apply('{\n    "arr": []\n}', [set(['arr', 0], 'x')], false);
    expect(r.text).toBe('{\n    "arr": [\n        "x"\n    ]\n}');
  });

  it('не записывает дефолт схемы, если ключа не было', () => {
    const r = apply(docker, [set([...ITEM0, 'status'], 'ENABLED')]);
    expect(r.skipped).toEqual([{ path: [...ITEM0, 'status'], reason: 'default-value' }]);
    expect(r.text).toBe(docker);
  });

  it('записывает ненулевой дефолт', () => {
    const r = apply(docker, [set([...ITEM0, 'history'], '7d')]);
    expect(r.text).toContain('"history": "7d"');
  });
});

describe('W2/JSON: удаление', () => {
  it('удаляет средний ключ (запятая после значения)', () => {
    const text = '{\n    "a": 1,\n    "b": 2,\n    "c": 3\n}';
    const r = apply(text, [remove(['b'])], false);
    expect(r.text).toBe('{\n    "a": 1,\n    "c": 3\n}');
  });

  it('удаляет последний ключ (запятая предыдущего)', () => {
    const text = '{\n    "a": 1,\n    "b": 2\n}';
    const r = apply(text, [remove(['b'])], false);
    expect(r.text).toBe('{\n    "a": 1\n}');
  });

  it('удаляет первый ключ', () => {
    const text = '{\n    "a": 1,\n    "b": 2\n}';
    const r = apply(text, [remove(['a'])], false);
    expect(r.text).toBe('{\n    "b": 2\n}');
  });

  it('единственный ключ – контейнер становится {}', () => {
    const r = apply('{\n    "a": 1\n}', [remove(['a'])], false);
    expect(r.text).toBe('{}');
  });

  it('удаляет элемент массива (перенумерация не нужна – индекс)', () => {
    const text = '{\n    "arr": [\n        1,\n        2,\n        3\n    ]\n}';
    const r = apply(text, [remove(['arr', 1])], false);
    expect(r.text).toBe('{\n    "arr": [\n        1,\n        3\n    ]\n}');
  });

  it('единственный элемент массива – []', () => {
    const r = apply('{\n    "arr": [\n        1\n    ]\n}', [remove(['arr', 0])], false);
    expect(r.text).toBe('{\n    "arr": []\n}');
  });

  it('инлайновый документ – удаление без потери пробелов', () => {
    const r = apply('{"a": 1, "b": 2}', [remove(['b'])], false);
    expect(r.text).toBe('{"a": 1}');
  });

  it('удаляет контейнер на фикстуре, результат проходит валидатор', () => {
    const r = apply(docker, [remove([...ITEM0, 'tags'])]);
    expect(r.skipped).toEqual([]);
    expect(valueAt(r.text, [...ITEM0, 'tags'])).toBeUndefined();
    expect(validatorErrors(r.text)).toEqual([]);
  });
});

describe('W2/JSON: round-trip и минимальность', () => {
  it('замена строки затрагивает ровно контент кавычек', () => {
    const text = '{"a": "old"}';
    const r = apply(text, [set(['a'], 'new')], false);
    expect(r.replacements).toHaveLength(1);
    const rep = r.replacements[0];
    expect(text.slice(rep.range.start, rep.range.end)).toBe('old');
    expect(r.text).toBe(text.slice(0, rep.range.start) + rep.newText + text.slice(rep.range.end));
  });

  it('комплексная правка проходит валидатор', () => {
    const r = apply(docker, [
      set([...TPL0, 'name'], 'Renamed'),
      set([...ITEM0, 'history'], '7d'),
      remove([...ITEM0, 'tags']),
    ]);
    expect(r.skipped).toEqual([]);
    expect(parseJson(r.text).errors).toEqual([]);
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('CRLF: вставка нового ключа с CRLF', () => {
    const text = '{\r\n    "a": 1\r\n}';
    const r = apply(text, [set(['b'], 2)], false);
    expect(r.text).toBe('{\r\n    "a": 1,\r\n    "b": 2\r\n}');
  });
});

describe('W2/JSON: ошибки и пропуска', () => {
  it('битый документ – все операции пропущены, текст не изменён', () => {
    const broken = '{"a": 1,}';
    const r = apply(broken, [set(['a'], 2), remove(['a'])]);
    expect(r.text).toBe(broken);
    expect(r.replacements).toEqual([]);
    expect(r.skipped).toHaveLength(2);
    expect(r.skipped.every((s) => s.reason === 'parse-error')).toBe(true);
  });

  it('отсутствующий ключ посередине пути – not-found', () => {
    const r = apply('{"a": {"b": 1}}', [set(['a', 'zz', 'yy'], 1)], false);
    expect(r.skipped).toEqual([{ path: ['a', 'zz', 'yy'], reason: 'not-found' }]);
  });

  it('строковый сегмент для массива – type-mismatch', () => {
    const r = apply('{"arr": [1]}', [set(['arr', 'x'], 2)], false);
    expect(r.skipped[0].reason).toBe('type-mismatch');
  });

  it('индекс за пределами массива – out-of-range', () => {
    const r = apply('{"arr": [1]}', [set(['arr', 5], 2)], false);
    expect(r.skipped[0].reason).toBe('out-of-range');
  });

  it('удаление отсутствующего ключа – not-found', () => {
    const r = apply('{"a": 1}', [remove(['zz'])], false);
    expect(r.skipped[0].reason).toBe('not-found');
    expect(r.text).toBe('{"a": 1}');
  });

  it('пересечение с уже применённой операцией – conflict', () => {
    const r = apply('{"a": 1}', [set(['a'], 2), remove(['a'])], false);
    expect(r.replacements).toHaveLength(1);
    expect(r.skipped).toEqual([{ path: ['a'], reason: 'conflict' }]);
  });
});
