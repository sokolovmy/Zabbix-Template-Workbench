/**
 * S1, критерий готовности: «на официальных шаблонах нет ни одной ошибки
 * разбора». Корпус `test/fixtures/corpus/<версия>/src/` – оригинальные
 * шаблоны Zabbix 6.0–8.2 (новый синтаксис выражений). Из каждого файла
 * извлекаются ключи айтемов, выражения/выражения восстановления триггеров
 * (включая зависимости) и формулы вычисляемых айтемов (`params` при
 * `type: CALCULATED`) и разбираются парсерами `core/lang` с теми опциями,
 * что использует Zabbix при импорте/API.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstNode } from '../../docs/contracts/ast';
import { parseYaml } from '../../src/core/parse/yaml';
import { parseExpression, parseItemKey } from '../../src/core/lang';

const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');
const VERSIONS = ['6.0', '7.0', '7.4', '8.0', '8.2'];

/** Опции как у CTriggerGeneral/validateCalcFormula (LLD-макросы – надмножество:
 *  разрешены и триггерам, и прототипам). */
const TRIGGER_OPTIONS = { usermacros: true, lldmacros: true };
const FORMULA_OPTIONS = {
  usermacros: true,
  lldmacros: true,
  calculated: true,
  hostMacro: true,
  emptyHost: true,
};

interface Collected {
  file: string;
  path: string;
  kind: 'key' | 'expression' | 'formula';
  value: string;
}

function scalarString(node: AstNode): string | null {
  return node.kind === 'scalar' && typeof node.value === 'string' ? node.value : null;
}

function collect(node: AstNode, path: string[], out: Collected[], file: string): void {
  switch (node.kind) {
    case 'document':
      collect(node.root, path, out, file);
      break;

    case 'entry':
      collect(node.value, path, out, file);
      break;

    case 'sequence':
      for (const item of node.items) {
        collect(item, path, out, file);
      }
      break;

    case 'scalar':
      break;

    case 'mapping': {
      const siblings = new Map<string, AstNode>();
      for (const entry of node.entries) {
        siblings.set(String(entry.key.value), entry.value);
      }

      for (const entry of node.entries) {
        const key = String(entry.key.value);
        const childPath = [...path, key];
        const value = scalarString(entry.value);

        if (value !== null) {
          if (key === 'key') {
            out.push({ file, path: childPath.join('/'), kind: 'key', value });
          } else if (
            (key === 'expression' || key === 'recovery_expression') &&
            !path.includes('global_regex')
          ) {
            out.push({ file, path: childPath.join('/'), kind: 'expression', value });
          } else if (key === 'params') {
            const typeNode = siblings.get('type');
            const type = typeNode !== undefined ? scalarString(typeNode) : null;
            if (type === 'CALCULATED') {
              out.push({ file, path: childPath.join('/'), kind: 'formula', value });
            }
          }
        }

        collect(entry.value, childPath, out, file);
      }
      break;
    }
  }
}

function corpusFiles(): Array<{ version: string; file: string; text: string }> {
  const files: Array<{ version: string; file: string; text: string }> = [];
  for (const version of VERSIONS) {
    const dir = join(CORPUS, version, 'src');
    if (!existsSync(dir)) {
      throw new Error(`нет корпуса ${version}: ${dir}`);
    }
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith('.yaml')) {
        continue;
      }
      files.push({
        version,
        file: `${version}/${name}`,
        text: readFileSync(join(dir, name), 'utf8'),
      });
    }
  }
  return files;
}

describe('корпус официальных шаблонов', () => {
  const files = corpusFiles();

  it('все файлы разбираются YAML-парсером без ошибок', () => {
    for (const { file, text } of files) {
      const result = parseYaml(text);
      expect(result.errors, file).toEqual([]);
    }
  });

  it('ключи, выражения и формулы – без ошибок разбора', () => {
    const collected: Collected[] = [];
    for (const { file, text } of files) {
      collect(parseYaml(text).document, [], collected, file);
    }

    // sanity: обход должен что-то найти
    const counts = { key: 0, expression: 0, formula: 0 };
    for (const item of collected) {
      counts[item.kind]++;
    }
    expect(counts.key).toBeGreaterThan(100);
    expect(counts.expression).toBeGreaterThan(100);
    expect(counts.formula).toBeGreaterThan(0);

    const failures: string[] = [];
    for (const item of collected) {
      const errors =
        item.kind === 'key'
          ? parseItemKey(item.value).errors
          : item.kind === 'expression'
            ? parseExpression(item.value, TRIGGER_OPTIONS).errors
            : parseExpression(item.value, FORMULA_OPTIONS).errors;

      if (errors.length > 0) {
        failures.push(
          `${item.file} ${item.path} [${item.kind}] ${JSON.stringify(item.value.slice(0, 120))}: ` +
            errors.map((e) => `${e.code}@${e.range.start} ${e.message}`).join('; '),
        );
      }
    }

    expect(failures.slice(0, 10)).toEqual([]);
    expect(failures, `всего ошибок: ${failures.length}`).toHaveLength(0);
  });
});
