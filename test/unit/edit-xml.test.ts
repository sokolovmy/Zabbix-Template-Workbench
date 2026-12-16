import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstNode } from '../../docs/contracts/ast';
import type { Rule, ValueMapNode } from '../../docs/contracts/diagnostics';
import { XML } from '../../docs/contracts/diagnostics';
import type { EditOp, EditPath, EditValue } from '../../docs/contracts/edit';
import { applyEdits } from '../../src/core/edit';
import { parseXml } from '../../src/core/parse/xml';
import { valueFromAst } from '../../src/core/rules/ast';
import { validateRules } from '../../src/core/rules/engine';
import { schemaHooks } from '../../src/core/schema/hooks';

const SCHEMAS = join(process.cwd(), 'schemas');
const FIXTURE = join(process.cwd(), 'test', 'fixtures', 'xml', 'confsync_tmpl.xml');

const confsync = readFileSync(FIXTURE, 'utf8');

const TPL0 = ['zabbix_export', 'templates', 'template'] as const;
const TPL1 = ['zabbix_export', 'templates', 'template1'] as const;
const ITEM0 = [...TPL1, 'items', 'item'] as const;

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

/** Ошибки валидатора (эталон V1/V2/V3 в портированном виде) – только severity=error. */
function validatorErrors(text: string): string[] {
  const { document, errors } = parseXml(text);
  if (errors.length > 0) return errors.map((e) => e.message);
  const value = valueFromAst(document);
  if (value.kind !== 'map') return ['not-a-map'];
  const zbx = (value as ValueMapNode).entries.get('zabbix_export');
  if (!zbx || zbx.kind !== 'map') return ['no-zabbix_export'];
  const v = (zbx as ValueMapNode).entries.get('version');
  const version = v && v.kind === 'scalar' ? String(v.value) : null;
  if (!version) return ['no-version'];
  const r = validateRules(rootRule(version), value, '/', {
    format: 'xml',
    strict: true,
    preview: true,
    hooks: schemaHooks(version),
  });
  return r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);
}

/** Скалярное значение по пути через AST (XML-скаляры всегда строки). */
function valueAt(text: string, path: EditPath): EditValue | undefined {
  const { document } = parseXml(text);
  let node: AstNode = document.root;
  for (const seg of path) {
    if (node.kind === 'mapping') {
      const e = node.entries.find((en) => String(en.key.value) === seg);
      if (!e) return undefined;
      node = e.value;
    } else {
      return undefined;
    }
  }
  return node.kind === 'scalar' ? node.value : undefined;
}

/** Ключи mapping по пути через AST (порядок объявления). */
function keysAt(text: string, path: EditPath): string[] {
  const { document } = parseXml(text);
  let node: AstNode = document.root;
  for (const seg of path) {
    if (node.kind !== 'mapping') return [];
    const e = node.entries.find((en) => String(en.key.value) === seg);
    if (!e) return [];
    node = e.value;
  }
  return node.kind === 'mapping' ? node.entries.map((en) => String(en.key.value)) : [];
}

describe('W2/XML: изменение значения', () => {
  it('меняет текстовый контент, экранируя & < >', () => {
    const r = apply('<a><b>old</b></a>', [set(['a', 'b'], 'x & y <z>')], false);
    expect(r.skipped).toEqual([]);
    expect(r.text).toBe('<a><b>x &amp; y &lt;z&gt;</b></a>');
    expect(valueAt(r.text, ['a', 'b'])).toBe('x & y <z>');
  });

  it('round-trip: сущности декодируются и кодируются обратно байт в байт', () => {
    const text = '<a><b>A&amp;B&lt;C&gt;D</b></a>';
    const r = apply(text, [set(['a', 'b'], 'A&B<C>D')], false);
    expect(r.replacements).toEqual([]);
    expect(r.text).toBe(text);
  });

  it('меняет значение на фикстуре, сохраняя остальное байт в байт', () => {
    const r = apply(confsync, [set([...TPL0, 'name'], 'Renamed')]);
    expect(r.skipped).toEqual([]);
    expect(r.replacements).toHaveLength(1);
    expect(r.text).toContain('<name>Renamed</name>');
    // всё вне диапазона замены – байт в байт
    const rep = r.replacements[0];
    expect(r.text).toBe(
      confsync.slice(0, rep.range.start) + rep.newText + confsync.slice(rep.range.end),
    );
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('round-trip имени на фикстуре возвращает файл побайтно', () => {
    const r1 = apply(confsync, [set([...TPL0, 'name'], 'Renamed')]);
    const r2 = apply(r1.text, [set([...TPL0, 'name'], 'bbbtmpl')]);
    expect(r2.text).toBe(confsync);
  });

  it('равенство текущему значению – no-op', () => {
    const r = apply(confsync, [set([...TPL0, 'name'], 'bbbtmpl')]);
    expect(r.replacements).toEqual([]);
    expect(r.text).toBe(confsync);
  });

  it('self-closing `<b/>` разворачивается в пару тегов', () => {
    const r = apply('<a><b/></a>', [set(['a', 'b'], 'v')], false);
    expect(r.text).toBe('<a><b>v</b></a>');
    expect(valueAt(r.text, ['a', 'b'])).toBe('v');
  });

  it('пустой тег `<b></b>` получает контент', () => {
    const r = apply('<a><b></b></a>', [set(['a', 'b'], 'v')], false);
    expect(r.text).toBe('<a><b>v</b></a>');
  });

  it('значение из пробелов пишется CDATA (как экспорт Zabbix)', () => {
    const r = apply('<a><b>x</b></a>', [set(['a', 'b'], '  ')], false);
    expect(r.text).toBe('<a><b><![CDATA[  ]]></b></a>');
    expect(parseXml(r.text).errors).toEqual([]);
    expect(valueAt(r.text, ['a', 'b'])).toBe('  ');
  });

  it('число/boolean записываются строкой (XML-скаляры – строки)', () => {
    const r = apply('<a><b>x</b></a>', [set(['a', 'b'], 42)], false);
    expect(r.text).toBe('<a><b>42</b></a>');
  });

  it('атрибут: замена контента с экранированием кавычки', () => {
    const r = apply('<a x="1"><b>2</b></a>', [set(['a', 'x'], 'q"q')], false);
    expect(r.text).toBe('<a x="q&quot;q"><b>2</b></a>');
    expect(valueAt(r.text, ['a', 'x'])).toBe('q"q');
  });

  it('скаляр заменяет контейнер, контейнер – скаляр', () => {
    const r1 = apply('<a><b><c>1</c></b></a>', [set(['a', 'b'], 'flat')], false);
    expect(r1.text).toBe('<a><b>flat</b></a>');
    const r2 = apply('<a><b>flat</b></a>', [set(['a', 'b'], { c: '1' })], false);
    expect(r2.text).toBe('<a><b><c>1</c></b></a>');
  });
});

describe('W2/XML: добавление', () => {
  it('ставит новый ключ в порядок экспорта Zabbix (history между delay и value_type)', () => {
    const text =
      '<zabbix_export><version>6.4</version><templates><template><name>T</name>' +
      '<items><item><name>i</name><type>ZABBIX_ACTIVE</type><key>k</key>' +
      '<delay>30s</delay><value_type>CHAR</value_type></item></items></template></templates></zabbix_export>';
    const r = apply(text, [
      set(['zabbix_export', 'templates', 'template', 'items', 'item', 'history'], '7d'),
    ]);
    expect(r.skipped).toEqual([]);
    // порядок schemas/6.4: … key, delay, history, value_type …
    expect(r.text).toContain(
      '<delay>30s</delay><history>7d</history><value_type>CHAR</value_type>',
    );
    expect(parseXml(r.text).errors).toEqual([]);
  });

  it('новый элемент группы – `<item>` с последующей нумерацией парсером', () => {
    const text =
      '<zabbix_export><version>6.4</version><templates><template><name>T</name>' +
      '<items><item><name>i</name><type>ZABBIX_ACTIVE</type><key>k</key>' +
      '<delay>30s</delay><value_type>CHAR</value_type></item></items></template></templates></zabbix_export>';
    const r = apply(text, [
      set(['zabbix_export', 'templates', 'template', 'items', 'item1'], {
        name: 'i2',
        type: 'ZABBIX_ACTIVE',
        key: 'k2',
        delay: '30s',
        value_type: 'CHAR',
      }),
    ]);
    expect(r.skipped).toEqual([]);
    expect(keysAt(r.text, ['zabbix_export', 'templates', 'template', 'items'])).toEqual([
      'item',
      'item1',
    ]);
    expect(parseXml(r.text).errors).toEqual([]);
  });

  it('элемент группы встаёт в позицию, где парсер даст нужный суффикс', () => {
    const text = '<items><item>A</item><item>B</item></items>';
    const r = apply(text, [set(['items', 'item2'], 'C')], false);
    expect(r.text).toBe('<items><item>A</item><item>B</item><item>C</item></items>');
    expect(keysAt(r.text, ['items'])).toEqual(['item', 'item1', 'item2']);
  });

  it('многозначный суффикс (item10) – корректная база и позиция', () => {
    const text = `<items>${'<item>A</item>'.repeat(10)}</items>`;
    const r = apply(text, [set(['items', 'item10'], 'J')], false);
    expect(r.skipped).toEqual([]);
    const keys = keysAt(r.text, ['items']);
    expect(keys).toContain('item10');
    expect(keys[keys.length - 1]).toBe('item10');
    expect(parseXml(r.text).errors).toEqual([]);
  });

  it('не записывает дефолт схемы, если тега не было', () => {
    const r = apply(confsync, [set([...ITEM0, 'status'], 'ENABLED')]);
    expect(r.skipped).toEqual([{ path: [...ITEM0, 'status'], reason: 'default-value' }]);
    expect(r.text).toBe(confsync);
  });

  it('список (массив) – повторные теги с prefix схемы', () => {
    const text =
      '<zabbix_export><version>6.4</version><templates><template><name>T</name>' +
      '<items><item><name>i</name><type>ZABBIX_ACTIVE</type><key>k</key>' +
      '<delay>30s</delay><value_type>CHAR</value_type></item></items></template></templates></zabbix_export>';
    const r = apply(text, [
      set(
        ['zabbix_export', 'templates', 'template', 'items', 'item', 'tags'],
        [{ tag: 'component', value: 'os' }],
      ),
    ]);
    expect(r.skipped).toEqual([]);
    // prefix схемы (items→item, tags→tag): повторный тег – `tag`, не `tags`.
    expect(r.text).toContain('<tags><tag><tag>component</tag><value>os</value></tag></tags>');
    expect(parseXml(r.text).errors).toEqual([]);
  });

  it('без схемы ключ добавляется в конец', () => {
    const r = apply('<a><b>1</b></a>', [set(['a', 'zz'], 'x')], false);
    expect(r.text).toBe('<a><b>1</b><zz>x</zz></a>');
  });

  it('вставка pretty-документа – отдельная строка с отступом', () => {
    const text = '<items>\n    <item>A</item>\n    <item>B</item>\n</items>';
    const r = apply(text, [set(['items', 'item2'], 'C')], false);
    expect(r.text).toBe(
      '<items>\n    <item>A</item>\n    <item>B</item>\n    <item>C</item>\n</items>',
    );
  });
});

describe('W2/XML: удаление', () => {
  it('удаляет элемент строкой (pretty), перенумеровывая хвост', () => {
    const text = '<items>\n    <item>A</item>\n    <item>B</item>\n    <item>C</item>\n</items>';
    const r = apply(text, [remove(['items', 'item1'])], false);
    expect(r.text).toBe('<items>\n    <item>A</item>\n    <item>C</item>\n</items>');
    expect(keysAt(r.text, ['items'])).toEqual(['item', 'item1']);
  });

  it('удаляет контейнер целиком', () => {
    const r = apply(confsync, [remove([...ITEM0, 'triggers'])]);
    expect(r.skipped).toEqual([]);
    expect(r.text).not.toContain('TemplateTrigger');
    expect(r.text).toContain('<key>tmpltrap</key>');
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('удаляет атрибут с предшествующим пробелом', () => {
    const r = apply('<a x="1" y="2"><b>3</b></a>', [remove(['a', 'x'])], false);
    expect(r.text).toBe('<a y="2"><b>3</b></a>');
  });

  it('удаляет единственный атрибут', () => {
    const r = apply('<a x="1"><b>3</b></a>', [remove(['a', 'x'])], false);
    expect(r.text).toBe('<a><b>3</b></a>');
  });

  it('не трогает соседние строки', () => {
    const text = '<a>\n    <b>1</b>\n    <c>2</c>\n</a>';
    const r = apply(text, [remove(['a', 'b'])], false);
    expect(r.text).toBe('<a>\n    <c>2</c>\n</a>');
  });
});

describe('W2/XML: round-trip и минимальность', () => {
  it('замена скаляра затрагивает ровно диапазон контента', () => {
    const text = '<a><b>old</b></a>';
    const r = apply(text, [set(['a', 'b'], 'new')], false);
    expect(r.replacements).toHaveLength(1);
    const rep = r.replacements[0];
    expect(text.slice(rep.range.start, rep.range.end)).toBe('old');
    expect(r.text).toBe(text.slice(0, rep.range.start) + rep.newText + text.slice(rep.range.end));
  });

  it('комплексная правка проходит валидатор', () => {
    const r = apply(confsync, [
      set([...TPL0, 'name'], 'Renamed'),
      set([...ITEM0, 'name'], 'RenamedItem'),
      remove([...ITEM0, 'triggers']),
    ]);
    expect(r.skipped).toEqual([]);
    expect(parseXml(r.text).errors).toEqual([]);
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('CRLF: вставка нового элемента с CRLF', () => {
    const text = '<items>\r\n    <item>A</item>\r\n</items>';
    const r = apply(text, [set(['items', 'item1'], 'B')], false);
    expect(r.text).toBe('<items>\r\n    <item>A</item>\r\n    <item>B</item>\r\n</items>');
  });
});

describe('W2/XML: ошибки и пропуска', () => {
  it('битый документ – все операции пропущены, текст не изменён', () => {
    const broken = '<a><b>1</a>';
    const r = apply(broken, [set(['a', 'b'], 'x'), remove(['a', 'b'])]);
    expect(r.text).toBe(broken);
    expect(r.replacements).toEqual([]);
    expect(r.skipped).toHaveLength(2);
    expect(r.skipped.every((s) => s.reason === 'parse-error')).toBe(true);
  });

  it('отсутствующий ключ посередине пути – not-found', () => {
    const r = apply('<a><b>1</b></a>', [set(['a', 'zz', 'yy'], 'x')], false);
    expect(r.skipped).toEqual([{ path: ['a', 'zz', 'yy'], reason: 'not-found' }]);
    expect(r.text).toBe('<a><b>1</b></a>');
  });

  it('числовой сегмент для mapping – type-mismatch', () => {
    const r = apply('<a><b>1</b></a>', [set(['a', 0], 'x')], false);
    expect(r.skipped[0].reason).toBe('type-mismatch');
  });

  it('удаление отсутствующего ключа – not-found', () => {
    const r = apply('<a><b>1</b></a>', [remove(['a', 'zz'])], false);
    expect(r.skipped[0].reason).toBe('not-found');
    expect(r.text).toBe('<a><b>1</b></a>');
  });

  it('пересечение с уже применённой операцией – conflict', () => {
    const r = apply('<a><b>1</b></a>', [set(['a', 'b'], 'x'), remove(['a', 'b'])], false);
    expect(r.replacements).toHaveLength(1);
    expect(r.skipped).toEqual([{ path: ['a', 'b'], reason: 'conflict' }]);
  });

  it('контейнерное значение для атрибута – type-mismatch', () => {
    const r = apply('<a x="1"><b>2</b></a>', [set(['a', 'x'], { y: 1 })], false);
    expect(r.skipped[0].reason).toBe('type-mismatch');
  });
});
