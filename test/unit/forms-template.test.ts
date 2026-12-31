/**
 * Тесты раскладки формы Template.
 *
 * Источники проверки:
 * - schemas/8.2.json – покрытие: каждое поле схемы есть в раскладке или в
 *   явном списке исключений (test/reference/forms/template.md, раздел «Поля схемы без
 *   строки»). Пути – относительные корня объекта шаблона (как в item-тесте).
 * - test/reference/forms/template.md – соответствие порядка, подписей и атрибутов строк.
 * - test/reference/ui/template-Template.html – подписи строк как
 *   подпоследовательность (захват содержит всю форму: все вкладки).
 * - PHP-форма template.edit.php не имеет переключателей видимости; сценарий
 *   один (все строки видимы), проверяется «не более одной строки на path».
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { templateLayout } from '../../src/core/forms/template.layout';
import { evaluateVisible } from '../../src/core/forms/visibility';
import type { FormRow, FormValue, TableColumn } from '../../src/contracts/view';

const ROOT = process.cwd();

interface SchemaNode {
  type: number;
  prefix?: string;
  rules?: Record<string, SchemaNode> | SchemaNode[];
}

/*
 * Битовые типы XML_* схемы Zabbix: 1 – строка, 2 – map, 4 – индексированный
 * массив, 8 – флаг обязательности (9/10/12 = 1/2/4 | 8), 16 – условный узел
 * (массив веток if/else), 32 – игнорировать (ветка else).
 */
function collectLeaves(node: SchemaNode, path: string): string[] {
  if (node.type & 32) return [];
  if (node.type & 16) {
    return (node.rules as SchemaNode[]).flatMap((branch) => collectLeaves(branch, path));
  }
  const base = node.type & 7;
  if (base === 4) {
    const rules = node.rules as Record<string, SchemaNode>;
    return collectLeaves(rules[node.prefix ?? ''], path);
  }
  if (base === 2) {
    const rules = node.rules as Record<string, SchemaNode>;
    return Object.entries(rules).flatMap(([key, child]) =>
      collectLeaves(child, path ? `${path}.${key}` : key),
    );
  }
  return [path];
}

function templateSchemaLeaves(): Set<string> {
  const schema = JSON.parse(readFileSync(join(ROOT, 'schemas', '8.2.json'), 'utf8'));
  let node: unknown = schema;
  for (const key of ['rules', 'templates', 'rules', 'template', 'rules']) {
    node = (node as Record<string, unknown>)[key];
  }
  const fields = node as Record<string, SchemaNode>;
  return new Set(Object.entries(fields).flatMap(([key, child]) => collectLeaves(child, key)));
}

// Колонка-таблица с вложенными колонками – контейнер, а не лист: добавляем
// только пути вложенных колонок.
function collectColumnPaths(rowPath: string, column: TableColumn, out: Set<string>): void {
  if (column.control === 'table' && column.columns) {
    for (const sub of column.columns) {
      collectColumnPaths(`${rowPath}.${column.path}`, sub, out);
    }
    return;
  }
  if (column.path) out.add(`${rowPath}.${column.path}`);
}

function layoutCoveragePaths(): Set<string> {
  const covered = new Set<string>();
  for (const tab of templateLayout.tabs) {
    for (const section of tab.sections) {
      for (const row of section.rows) {
        if (row.control === 'table' && row.columns) {
          for (const column of row.columns) {
            if (row.path) collectColumnPaths(row.path, column, covered);
          }
        } else if (row.path) {
          covered.add(row.path);
        }
      }
    }
  }
  return covered;
}

// Явный список исключений из test/reference/forms/template.md («Поля схемы без строки»).
const EXCLUDED_LEAVES = [
  'uuid',
  'wizard_ready',
  'readme',
  'vendor.name',
  'vendor.version',
  'valuemaps.uuid',
];
const EXCLUDED_SUBTREES = ['items', 'discovery_rules', 'httptests', 'dashboards', 'macros.config'];

function isExcluded(leaf: string): boolean {
  return (
    EXCLUDED_LEAVES.includes(leaf) ||
    EXCLUDED_SUBTREES.some((prefix) => leaf === prefix || leaf.startsWith(`${prefix}.`))
  );
}

describe('template layout — coverage of schema 8.2', () => {
  const leaves = templateSchemaLeaves();

  it('has every schema field in the layout or in the exclusion list', () => {
    const covered = layoutCoveragePaths();
    const uncovered = [...leaves].filter((leaf) => !covered.has(leaf) && !isExcluded(leaf));
    expect(uncovered).toEqual([]);
  });

  it('has no invented paths outside the schema', () => {
    const invented = [...layoutCoveragePaths()].filter((path) => !leaves.has(path));
    expect(invented).toEqual([]);
  });

  it('has no stale exclusions', () => {
    for (const leaf of EXCLUDED_LEAVES) {
      expect(leaves.has(leaf), `excluded leaf ${leaf}`).toBe(true);
    }
    for (const prefix of EXCLUDED_SUBTREES) {
      expect(
        [...leaves].some((leaf) => leaf.startsWith(`${prefix}.`)),
        `subtree ${prefix}`,
      ).toBe(true);
    }
  });
});

function parseMdRowTables(): Map<string, string[][]> {
  const md = readFileSync(join(ROOT, 'test', 'reference', 'forms', 'template.md'), 'utf8');
  const tables = new Map<string, string[][]>();
  let current: string | null = null;
  for (const line of md.split('\n')) {
    const heading = line.match(/^## Вкладка (.+)$/);
    if (heading) {
      current = heading[1].trim();
      tables.set(current, []);
      continue;
    }
    if (line.startsWith('## ')) {
      current = null;
      continue;
    }
    if (current === null || !line.startsWith('|')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (/^\d+$/.test(cells[0])) tables.get(current)!.push(cells);
  }
  return tables;
}

describe('template layout — test/reference/forms/template.md conformance', () => {
  const tables = parseMdRowTables();

  it('documents the same tabs in the same order', () => {
    expect([...tables.keys()]).toEqual(templateLayout.tabs.map((tab) => tab.label));
  });

  it('lists the same rows with the same attributes in the same order', () => {
    for (const tab of templateLayout.tabs) {
      const rows = tab.sections.flatMap((section) => section.rows);
      const mdRows = tables.get(tab.label) ?? [];
      expect(mdRows.length, `${tab.label}: number of rows`).toBe(rows.length);
      rows.forEach((row, index) => {
        const cells = mdRows[index];
        const at = `${tab.label} row ${index + 1}`;
        expect(cells[0], at).toBe(String(index + 1));
        expect(cells[1], at).toBe(row.id);
        expect(cells[2], at).toBe(row.label === '' ? '(без подписи)' : row.label);
        expect(cells[3], at).toBe(row.path ?? '');
        expect(cells[4], at).toBe(row.control);
        expect(cells[5], at).toBe(row.width ?? '');
        expect(cells[6], at).toBe(row.required ? 'yes' : '');
        expect(cells[7], at).toBe(row.since ?? '');
        expect(cells[8] === '—', `${at}: visibility column`).toBe(row.visibleIf === undefined);
      });
    }
  });
});

function extractLabels(html: string): string[] {
  return [...html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)].map((match) =>
    match[1]
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

describe('template layout — R0 reference labels', () => {
  // Захват template-Template.html содержит всю форму (все вкладки).
  const refHtml = readFileSync(
    join(ROOT, 'test', 'reference', 'ui', 'template-Template.html'),
    'utf8',
  );
  const refLabels = extractLabels(refHtml);

  it('captured the template form at all', () => {
    expect(refLabels).toContain('Template name');
    expect(refLabels).toContain('Template macros');
    expect(refLabels).toContain('Value mapping');
  });

  it('keeps every non-empty row label as an ordered subsequence of the reference', () => {
    for (const tab of templateLayout.tabs) {
      const labels = tab.sections
        .flatMap((section) => section.rows)
        .map((row) => row.label)
        .filter((label) => label !== '' && !label.startsWith('Vendor'));
      let position = 0;
      for (const label of labels) {
        const index = refLabels.indexOf(label, position);
        expect(
          index,
          `${tab.label}: label «${label}» missing after ref position ${position}`,
        ).toBeGreaterThanOrEqual(0);
        position = index + 1;
      }
    }
  });
});

const ALL_ROWS: { tab: string; row: FormRow }[] = templateLayout.tabs.flatMap((tab) =>
  tab.sections.flatMap((section) => section.rows.map((row) => ({ tab: tab.label, row }))),
);

const SCENARIOS: { name: string; values: Record<string, FormValue> }[] = [
  { name: 'default', values: {} },
];

describe('template layout — visibility', () => {
  for (const scenario of SCENARIOS) {
    it(`shows exactly the expected rows for ${scenario.name}`, () => {
      const actual = ALL_ROWS.filter(({ row }) =>
        evaluateVisible(row.visibleIf, scenario.values),
      ).map(({ row }) => row.id);
      const expected = ALL_ROWS.map(({ row }) => row.id);
      expect(actual).toEqual(expected);
    });
  }

  it('shows at most one row per path inside each tab', () => {
    for (const scenario of SCENARIOS) {
      const visible = ALL_ROWS.filter(({ row }) => evaluateVisible(row.visibleIf, scenario.values));
      for (const tab of templateLayout.tabs) {
        const paths = visible
          .filter(({ tab: tabLabel, row }) => tabLabel === tab.label && row.path !== null)
          .map(({ row }) => row.path as string);
        expect(new Set(paths).size, `${scenario.name}/${tab.label}: unique paths`).toBe(
          paths.length,
        );
      }
    }
  });
});
