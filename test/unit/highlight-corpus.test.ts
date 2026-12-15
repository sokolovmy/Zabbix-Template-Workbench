/**
 * H1, критерий готовности: «токены стоят точно на многострочных и
 * экранированных значениях». Корпус `test/fixtures/corpus/<версия>/src/` –
 * официальные шаблоны Zabbix 6.0–8.2. Инварианты:
 *  1. карта экранирования каждого строкового скаляра строится (не null) и
 *     контент стоит точно на своих символах (разделители свёртки – на
 *     переводах строк, экранированные символы – на начале последовательности);
 *  2. токены подсветки внутри документа, отсортированы и не пересекаются;
 *  3. подсветка что-то находит (выражения, формулы, JS-параметры).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstNode, AstScalarNode } from '../../docs/contracts/ast';
import { parseYaml } from '../../src/core/parse/yaml';
import { buildValueOffsets, collectSemanticTokens } from '../../src/core/highlight';

const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');
const VERSIONS = ['6.0', '7.0', '7.4', '8.0', '8.2'];

function corpusFiles(): Array<{ version: string; file: string; text: string }> {
  const files: Array<{ version: string; file: string; text: string }> = [];
  for (const version of VERSIONS) {
    const dir = join(CORPUS, version, 'src');
    if (!existsSync(dir)) {
      throw new Error(`нет корпуса ${version}: ${dir}`);
    }
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith('.yaml')) continue;
      files.push({
        version,
        file: `${version}/${name}`,
        text: readFileSync(join(dir, name), 'utf8'),
      });
    }
  }
  return files;
}

function walkScalars(node: AstNode, fn: (n: AstScalarNode) => void): void {
  if (node.kind === 'scalar') {
    fn(node);
    return;
  }
  if (node.kind === 'document') walkScalars(node.root, fn);
  else if (node.kind === 'entry') walkScalars(node.value, fn);
  else if (node.kind === 'mapping') for (const e of node.entries) walkScalars(e.value, fn);
  else if (node.kind === 'sequence') for (const i of node.items) walkScalars(i, fn);
}

describe('корпус официальных шаблонов', () => {
  const files = corpusFiles();

  it('карта экранирования строится и стоит точно на всех скалярах', () => {
    const failures: string[] = [];
    let checked = 0;
    for (const { file, text } of files) {
      const { document } = parseYaml(text);
      walkScalars(document, (node) => {
        if (node.implicit || node.valueRange === null) return;
        if (typeof node.value !== 'string' || node.value === '') return;
        checked++;
        const offsets = buildValueOffsets(text, node);
        if (offsets === null) {
          failures.push(
            `${file}: null map style=${node.style} value=${JSON.stringify(node.value.slice(0, 80))}`,
          );
          return;
        }
        if (offsets.length !== node.value.length + 1) {
          failures.push(
            `${file}: length ${offsets.length} != ${node.value.length + 1} style=${node.style}`,
          );
          return;
        }
        for (let k = 0; k < node.value.length; k++) {
          const doc = text[offsets[k]];
          const val = node.value[k];
          if (doc === val || doc === '\n' || doc === '\r') continue;
          if (node.style === 'double' && doc === '\\') continue;
          failures.push(
            `${file}: mismatch style=${node.style} k=${k} val=${JSON.stringify(val)} doc=${JSON.stringify(doc)} ctx=${JSON.stringify(node.value.slice(Math.max(0, k - 20), k + 20))}`,
          );
          return;
        }
      });
    }
    expect(checked).toBeGreaterThan(1000);
    expect(failures.slice(0, 10)).toEqual([]);
    expect(failures, `всего ошибок: ${failures.length}`).toHaveLength(0);
  });

  it('токены внутри документа, отсортированы, не пересекаются', () => {
    const failures: string[] = [];
    let total = 0;
    for (const { file, text, version } of files) {
      const tokens = collectSemanticTokens(text, version);
      total += tokens.length;
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.start < 0 || t.end > text.length || t.end <= t.start) {
          failures.push(`${file}: bad range ${t.start}..${t.end} ${t.type}`);
        }
        if (i > 0 && t.start < tokens[i - 1].end) {
          failures.push(`${file}: overlap at ${t.start} (${t.type} после ${tokens[i - 1].type})`);
        }
      }
    }
    expect(total).toBeGreaterThan(100);
    expect(failures.slice(0, 10)).toEqual([]);
    expect(failures, `всего ошибок: ${failures.length}`).toHaveLength(0);
  });

  it('выражения и формулы корпуса разбираются без потери токенов', () => {
    // выражения корпуса – новый синтаксис; ошибки разбора не должны
    // уничтожать токены (восстановление S1 инкрементально)
    let withTokens = 0;
    for (const { text, version } of files) {
      const tokens = collectSemanticTokens(text, version);
      if (tokens.length > 0) withTokens++;
    }
    expect(withTokens).toBe(files.length);
  });
});
