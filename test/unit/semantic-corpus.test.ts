/**
 * S2, критерий готовности: «на официальных шаблонах нет семантических
 * ошибок». Корпус `test/fixtures/corpus/<версия>/src/` – оригинальные
 * шаблоны Zabbix 6.0–8.2. Семантический проход не должен давать ошибок
 * (uuid-format/uuid-duplicate); предупреждения – только reference-unresolved
 * (ссылки за пределы файла: у 6.0 нет секции template_groups).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseYaml } from '../../src/core/parse/yaml';
import { analyzeSemantics } from '../../src/core/semantic';
import type { Diagnostic } from '../../docs/contracts/diagnostics';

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
      if (name.endsWith('.yaml')) {
        files.push({
          version,
          file: `${version}/${name}`,
          text: readFileSync(join(dir, name), 'utf8'),
        });
      }
    }
  }
  return files;
}

describe('корпус официальных шаблонов – семантика', () => {
  const files = corpusFiles();

  it('все файлы разбираются YAML без ошибок', () => {
    for (const { file, text } of files) {
      expect(parseYaml(text).errors, file).toEqual([]);
    }
  });

  it('нет семантических ошибок (uuid-format/uuid-duplicate)', () => {
    const errors: string[] = [];
    let totalRefs = 0;
    let totalObjects = 0;

    for (const { file, text, version } of files) {
      const { index, diagnostics } = analyzeSemantics(text, version);
      totalRefs += index.references.length;
      totalObjects += index.objects.length;

      for (const d of diagnostics) {
        if (d.severity === 'error') {
          errors.push(`${file}: [${d.code}] ${d.path}: ${d.message}`);
        }
      }
    }

    // sanity: обход должен находить объекты и ссылки
    expect(totalObjects).toBeGreaterThan(3000);
    expect(totalRefs).toBeGreaterThan(5000);
    expect(errors.slice(0, 10)).toEqual([]);
    expect(errors, `всего ошибок: ${errors.length}`).toHaveLength(0);
  });

  it('предупреждения – только reference-unresolved (ссылки вне файла)', () => {
    const unexpected: string[] = [];
    const warningKinds: Record<string, number> = {};
    let totalWarnings = 0;

    for (const { file, text, version } of files) {
      const { diagnostics } = analyzeSemantics(text, version);

      for (const d of diagnostics) {
        if (d.severity === 'warning') {
          totalWarnings++;
          if (d.code !== 'reference-unresolved') {
            unexpected.push(`${file}: [${d.code}] ${d.path}`);
          } else {
            // все предупреждения корпуса – группы 6.0-шаблонов (внешние)
            warningKinds[file.split('/')[0]] = (warningKinds[file.split('/')[0]] ?? 0) + 1;
          }
        }
      }
    }

    expect(unexpected).toEqual([]);
    // 6.0-шаблоны не содержат секцию template_groups – их ссылки на группы
    // ведут за пределы файла (предупреждение); 7.0+ разрешаются в файле.
    expect(totalWarnings).toBeGreaterThan(0);
    expect(Object.keys(warningKinds)).toEqual(['6.0']);
  });
});
