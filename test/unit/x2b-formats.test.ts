import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstDocumentNode, AstNode, AstScalarNode } from '../../docs/contracts/ast';
import { parseXml } from '../../src/core/parse/xml';
import { parseJson } from '../../src/core/parse/json';
import { parseDocument } from '../../src/core/document';
import { completeAt, generateQuickFixes } from '../../src/core/complete';
import { contextFromInfo } from '../../src/extension/completion';
import { validateDocumentCore } from '../../src/extension/diagnostics';
import { collectSemanticTokens } from '../../src/core/highlight';
import { buildValueOffsets } from '../../src/core/highlight/valueMap';

const SCHEMAS = join(process.cwd(), 'schemas');
const FIX = join(process.cwd(), 'test', 'fixtures', 'document');

const FORMATS = ['yaml', 'xml', 'json'] as const;
const EXT: Record<(typeof FORMATS)[number], string> = { yaml: '.yaml', xml: '.xml', json: '.json' };

function text(name: string, format: (typeof FORMATS)[number]): string {
  return readFileSync(join(FIX, `${name}${EXT[format]}`), 'utf8');
}

/** Первый скаляр-строка в дереве (для карт экранирования). */
function firstScalar(document: AstDocumentNode): AstScalarNode {
  const walk = (node: AstNode): AstScalarNode | null => {
    if (node.kind === 'scalar') return node;
    if (node.kind === 'document') return walk(node.root);
    if (node.kind === 'entry') return walk(node.value);
    if (node.kind === 'mapping') {
      for (const entry of node.entries) {
        const found = walk(entry.value);
        if (found) return found;
      }
      return null;
    }
    for (const item of node.items) {
      const found = walk(item);
      if (found) return found;
    }
    return null;
  };
  const found = walk(document);
  if (!found) throw new Error('scalar not found');
  return found;
}

describe('X2b: вставки дополнения в трёх форматах', () => {
  const POS: Record<(typeof FORMATS)[number], (t: string) => number> = {
    // cursor on a fresh line inside the template object
    yaml: (t) => t.indexOf('      groups:'),
    xml: (t) => t.lastIndexOf('</template>'),
    json: (t) => t.indexOf('"groups"'),
  };

  for (const f of FORMATS) {
    it(`${f}: ключи с вставками формата`, () => {
      const t = text('base', f);
      const info = parseDocument(t, f);
      const ctx = contextFromInfo(info, POS[f](t), '8.2', SCHEMAS, t);
      expect(ctx, 'контекст null').not.toBeNull();
      const result = completeAt(ctx!);
      const inserts = result.items.map((i) => i.insertText);
      if (f === 'yaml') expect(inserts).toContain('groups: ');
      if (f === 'xml') expect(inserts).toContain('<groups></groups>');
      if (f === 'json') expect(inserts).toContain('"groups": ');
    });
  }
});

describe('X2b: позиции quick fix в трёх форматах', () => {
  const fixFor = (name: string, f: (typeof FORMATS)[number]) => {
    const t = text(name, f);
    const { diagnostics } = validateDocumentCore(t, SCHEMAS, f);
    const diag = diagnostics.find((d) => d.severity === 'error');
    expect(diag, `${name}/${f}: диагностики нет`).toBeDefined();
    const pos = diag!.range ? diag!.range.start : 0;
    const fixes = generateQuickFixes(
      { code: diag!.code, message: diag!.message, path: diag!.path, tag: diag!.tag },
      t,
      pos,
      f,
    );
    expect(fixes.length, `${name}/${f}: фиксов нет`).toBeGreaterThan(0);
    return { fix: fixes[0], t };
  };

  it('xml: удаление лишнего тега – диапазон пары тегов', () => {
    const { fix, t } = fixFor('extra-tag', 'xml');
    expect(t.slice(fix.range.start, fix.range.end)).toBe('<unexpected_tag>x</unexpected_tag>');
  });

  it('json: удаление лишнего ключа – диапазон записи', () => {
    const { fix, t } = fixFor('extra-tag', 'json');
    expect(t.slice(fix.range.start, fix.range.end)).toMatch(/^"unexpected_tag": "x"/);
  });

  it('yaml: удаление лишнего ключа – строка ключа', () => {
    const { fix, t } = fixFor('extra-tag', 'yaml');
    expect(t.slice(fix.range.start, fix.range.end)).toContain('unexpected_tag');
  });

  it('добавление отсутствующего ключа – синтаксис формата', () => {
    const yaml = fixFor('missing-tag', 'yaml');
    expect(yaml.fix.insertText).toBe("\n  groups: ''");
    const xml = fixFor('missing-tag', 'xml');
    expect(xml.fix.insertText).toBe('\n<groups></groups>');
    const json = fixFor('missing-tag', 'json');
    expect(json.fix.insertText.endsWith('"groups": ""')).toBe(true);
  });
});

describe('X2b: позиции токенов в трёх форматах', () => {
  for (const f of FORMATS) {
    it(`${f}: токены вложенного кода на месте`, () => {
      const t = text('nested-code', f);
      const tokens = collectSemanticTokens(t, '8.2', f);
      expect(tokens.length, 'токенов нет').toBeGreaterThan(0);
      for (let i = 1; i < tokens.length; i++) {
        expect(tokens[i].start, 'пересечение').toBeGreaterThanOrEqual(tokens[i - 1].end);
      }
      const keyword = tokens.find((tok) => tok.type === 'keyword');
      expect(keyword, 'keyword нет').toBeDefined();
      expect(t.slice(keyword!.start, keyword!.end)).toBe('return');
    });
  }
});

describe('X2b: карта экранирования xml и json', () => {
  it('xml: сущности раскрываются и отображаются точно', () => {
    const t = '<root><a>&amp;&#65;&#x42;</a></root>';
    const { document } = parseXml(t);
    const offsets = buildValueOffsets(t, firstScalar(document), 'xml');
    expect(offsets).not.toBeNull();
    expect(t.slice(offsets![0], offsets![0] + 5)).toBe('&amp;');
    expect(t.slice(offsets![1], offsets![1] + 5)).toBe('&#65;');
    expect(t.slice(offsets![2], offsets![2] + 6)).toBe('&#x42;');
  });

  it('json: экранирование строк снимается и отображается точно', () => {
    const t = '{"a": "x\\ny\\u0041"}';
    const { document } = parseJson(t);
    const offsets = buildValueOffsets(t, firstScalar(document), 'json');
    expect(offsets).not.toBeNull();
    expect(t.slice(offsets![1], offsets![1] + 2)).toBe('\\n');
    expect(t.slice(offsets![3], offsets![3] + 6)).toBe('\\u0041');
  });

  it('xml/json: рассогласование значения – null', () => {
    const t = '<root><a>&amp;</a></root>';
    const { document } = parseXml(t);
    const scalar = firstScalar(document);
    // значение узла '&', но карта для yaml-свёртки не совпадает – null
    expect(buildValueOffsets(t, scalar, 'yaml')).toBeNull();
    expect(buildValueOffsets(t, scalar, 'xml')).not.toBeNull();
  });
});
