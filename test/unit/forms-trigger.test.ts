/**
 * Тесты раскладки формы Trigger / Trigger prototype.
 *
 * Источники проверки:
 * - schemas/8.2.json – покрытие: каждое поле схемы есть в раскладке или в
 *   явном списке исключений (test/reference/forms/trigger.md, раздел «Поля схемы без строки»).
 * - test/reference/forms/trigger.md – соответствие порядка, подписей и атрибутов строк.
 * - test/reference/ui/trigger-Trigger.html и
 *   trigger-prototype-Trigger_prototype.html – подписи строк как
 *   подпоследовательность.
 * - PHP-форма `ui/app/partials/trigger.edit.trigger.tab.php` и условия `if`
 *   схемы 8.2 – матрица видимости (recovery_mode, correlation_mode).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { triggerLayout, triggerPrototypeLayout } from '../../src/core/forms/trigger.layout';
import { evaluateVisible } from '../../src/core/forms/visibility';
import type { FormLayout, FormRow, FormValue } from '../../src/contracts/view';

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

function schemaLeaves(branch: string[]): Set<string> {
  const schema = JSON.parse(readFileSync(join(ROOT, 'schemas', '8.2.json'), 'utf8'));
  let node: unknown = schema;
  for (const key of branch) {
    node = (node as Record<string, unknown>)[key];
  }
  const fields = node as Record<string, SchemaNode>;
  return new Set(Object.entries(fields).flatMap(([key, child]) => collectLeaves(child, key)));
}

const TRIGGER_BRANCH = [
  'rules',
  'hosts',
  'rules',
  'host',
  'rules',
  'items',
  'rules',
  'item',
  'rules',
  'triggers',
  'rules',
  'trigger',
  'rules',
];

const TRIGGER_PROTOTYPE_BRANCH = [
  'rules',
  'hosts',
  'rules',
  'host',
  'rules',
  'discovery_rules',
  'rules',
  'discovery_rule',
  'rules',
  'trigger_prototypes',
  'rules',
  'trigger_prototype',
  'rules',
];

function layoutCoveragePaths(layout: FormLayout): Set<string> {
  const covered = new Set<string>();
  for (const tab of layout.tabs) {
    for (const section of tab.sections) {
      for (const row of section.rows) {
        if (row.control === 'table' && row.columns) {
          for (const column of row.columns) {
            if (row.path && column.path) covered.add(`${row.path}.${column.path}`);
          }
        } else if (row.path) {
          covered.add(row.path);
        }
      }
    }
  }
  return covered;
}

// Явный список исключений из test/reference/forms/trigger.md («Поля схемы без строки»).
const EXCLUDED_LEAVES: string[] = [];
const EXCLUDED_SUBTREES: string[] = [];

function isExcluded(leaf: string): boolean {
  return (
    EXCLUDED_LEAVES.includes(leaf) ||
    EXCLUDED_SUBTREES.some((prefix) => leaf === prefix || leaf.startsWith(`${prefix}.`))
  );
}

// Заголовки вкладок могут быть многословными («Trigger prototype»).
function parseMdRowTables(): Map<string, string[][]> {
  const md = readFileSync(join(ROOT, 'test', 'reference', 'forms', 'trigger.md'), 'utf8');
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

function extractLabels(html: string): string[] {
  return [...html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)].map((match) =>
    match[1]
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

describe('trigger layout — coverage of schema 8.2', () => {
  const leaves = schemaLeaves(TRIGGER_BRANCH);
  const protoLeaves = schemaLeaves(TRIGGER_PROTOTYPE_BRANCH);

  it('has every trigger schema field in the layout or in the exclusion list', () => {
    const covered = layoutCoveragePaths(triggerLayout);
    const uncovered = [...leaves].filter((leaf) => !covered.has(leaf) && !isExcluded(leaf));
    expect(uncovered).toEqual([]);
  });

  it('has every trigger-prototype schema field in the layout or in the exclusion list', () => {
    const covered = layoutCoveragePaths(triggerPrototypeLayout);
    const uncovered = [...protoLeaves].filter((leaf) => !covered.has(leaf) && !isExcluded(leaf));
    expect(uncovered).toEqual([]);
  });

  it('has no invented trigger paths outside the schema', () => {
    const invented = [...layoutCoveragePaths(triggerLayout)].filter((path) => !leaves.has(path));
    expect(invented).toEqual([]);
  });

  it('has no invented trigger-prototype paths outside the schema', () => {
    const invented = [...layoutCoveragePaths(triggerPrototypeLayout)].filter(
      (path) => !protoLeaves.has(path),
    );
    expect(invented).toEqual([]);
  });

  it('has no stale exclusions', () => {
    for (const leaf of EXCLUDED_LEAVES) {
      expect(leaves.has(leaf) || protoLeaves.has(leaf), `excluded leaf ${leaf}`).toBe(true);
    }
    for (const prefix of EXCLUDED_SUBTREES) {
      const hit =
        [...leaves].some((leaf) => leaf.startsWith(`${prefix}.`)) ||
        [...protoLeaves].some((leaf) => leaf.startsWith(`${prefix}.`));
      expect(hit, `subtree ${prefix}`).toBe(true);
    }
  });

  it('prototype rows equal base rows plus discover, status label differs', () => {
    const baseRows = triggerLayout.tabs.flatMap((tab) =>
      tab.sections.flatMap((section) => section.rows),
    );
    const protoRows = triggerPrototypeLayout.tabs.flatMap((tab) =>
      tab.sections.flatMap((section) => section.rows),
    );
    const baseIds = baseRows.map((row) => row.id);
    const protoIds = protoRows.map((row) => row.id);
    expect(protoIds.length).toBe(baseIds.length + 1);
    expect(protoIds.filter((id) => id !== 'discover')).toEqual(baseIds);
    const protoFirstTab = triggerPrototypeLayout.tabs[0].sections[0].rows.map((row) => row.id);
    expect(protoFirstTab[protoFirstTab.length - 1]).toBe('discover');
    expect(triggerPrototypeLayout.tabs[0].label).toBe('Trigger prototype');
    expect(triggerLayout.tabs[0].label).toBe('Trigger');
    const baseStatus = baseRows.find((row) => row.id === 'status');
    const protoStatus = protoRows.find((row) => row.id === 'status');
    expect(baseStatus!.label).toBe('Enabled');
    expect(protoStatus!.label).toBe('Create enabled');
    const discoverRow = protoRows.find((row) => row.id === 'discover');
    expect(discoverRow).toBeDefined();
    expect(discoverRow!.path).toBe('discover');
    expect(discoverRow!.control).toBe('checkbox');
    expect(discoverRow!.since).toBe('5.0');
  });

  it('lists the same rows with the same attributes in the same order (base)', () => {
    const tables = parseMdRowTables();
    for (const tab of triggerLayout.tabs) {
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

  it('lists the same rows with the same attributes in the same order (prototype)', () => {
    const tables = parseMdRowTables();
    for (const tab of triggerPrototypeLayout.tabs) {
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
      });
    }
  });
});

describe('trigger layout — R0 reference labels', () => {
  it('keeps every non-empty row label as an ordered subsequence of the reference (base)', () => {
    const refLabels = extractLabels(
      readFileSync(join(ROOT, 'test', 'reference', 'ui', 'trigger-Trigger.html'), 'utf8'),
    );
    expect(refLabels).toContain('Name');
    for (const tab of triggerLayout.tabs) {
      const labels = tab.sections
        .flatMap((section) => section.rows)
        .map((row) => row.label)
        .filter((label) => label !== '');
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

  it('keeps every non-empty row label as an ordered subsequence of the reference (prototype)', () => {
    const refLabels = extractLabels(
      readFileSync(
        join(ROOT, 'test', 'reference', 'ui', 'trigger-prototype-Trigger_prototype.html'),
        'utf8',
      ),
    );
    expect(refLabels).toContain('Create enabled');
    for (const tab of triggerPrototypeLayout.tabs) {
      const labels = tab.sections
        .flatMap((section) => section.rows)
        .map((row) => row.label)
        .filter((label) => label !== '');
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

const ALL_ROWS: { tab: string; row: FormRow }[] = triggerLayout.tabs.flatMap((tab) =>
  tab.sections.flatMap((section) => section.rows.map((row) => ({ tab: tab.label, row }))),
);

const ALWAYS_VISIBLE = [
  'name',
  'event_name',
  'opdata',
  'priority',
  'expression',
  'recovery_mode',
  'type',
  'correlation_mode',
  'manual_close',
  'url_name',
  'url',
  'description',
  'status',
  'tags',
  'dependencies',
];

const SCENARIOS: { name: string; values: Record<string, FormValue>; extra: string[] }[] = [
  {
    name: 'recovery_mode=EXPRESSION, correlation_mode=DISABLED',
    values: { recovery_mode: 'EXPRESSION', correlation_mode: 'DISABLED' },
    extra: [],
  },
  {
    name: 'recovery_mode=RECOVERY_EXPRESSION, correlation_mode=DISABLED',
    values: { recovery_mode: 'RECOVERY_EXPRESSION', correlation_mode: 'DISABLED' },
    extra: ['recovery_expression'],
  },
  {
    name: 'recovery_mode=NONE, correlation_mode=TAG_VALUE',
    values: { recovery_mode: 'NONE', correlation_mode: 'TAG_VALUE' },
    extra: ['correlation_tag'],
  },
  {
    name: 'recovery_mode=RECOVERY_EXPRESSION, correlation_mode=TAG_VALUE',
    values: { recovery_mode: 'RECOVERY_EXPRESSION', correlation_mode: 'TAG_VALUE' },
    extra: ['recovery_expression', 'correlation_tag'],
  },
];

describe('trigger layout — visibility by switchers', () => {
  it('covers every recovery_mode and correlation_mode option with a scenario', () => {
    const recoveryRow = ALL_ROWS.find(({ row }) => row.id === 'recovery_mode')?.row;
    const correlationRow = ALL_ROWS.find(({ row }) => row.id === 'correlation_mode')?.row;
    const recoveryOptions = (recoveryRow?.options ?? []).map((option) => option.value);
    const correlationOptions = (correlationRow?.options ?? []).map((option) => option.value);
    const usedRecovery = new Set(SCENARIOS.map((s) => s.values.recovery_mode as string));
    const usedCorrelation = new Set(SCENARIOS.map((s) => s.values.correlation_mode as string));
    for (const value of recoveryOptions) {
      expect(usedRecovery.has(value), `recovery_mode ${value} has no scenario`).toBe(true);
    }
    for (const value of correlationOptions) {
      expect(usedCorrelation.has(value), `correlation_mode ${value} has no scenario`).toBe(true);
    }
  });

  for (const scenario of SCENARIOS) {
    it(`shows exactly the expected rows for ${scenario.name}`, () => {
      const expectedIds = new Set([...ALWAYS_VISIBLE, ...scenario.extra]);
      const expected = ALL_ROWS.filter(({ row }) => expectedIds.has(row.id)).map(
        ({ row }) => row.id,
      );
      const actual = ALL_ROWS.filter(({ row }) =>
        evaluateVisible(row.visibleIf, scenario.values),
      ).map(({ row }) => row.id);
      expect(actual).toEqual(expected);
    });
  }

  it('shows at most one row per path inside each tab', () => {
    for (const scenario of SCENARIOS) {
      const visible = ALL_ROWS.filter(({ row }) => evaluateVisible(row.visibleIf, scenario.values));
      for (const tab of triggerLayout.tabs) {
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
