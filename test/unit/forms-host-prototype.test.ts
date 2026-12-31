/**
 * Тесты раскладки формы Host prototype.
 *
 * Источники проверки:
 * - schemas/8.2.json – покрытие: каждое поле ветки host_prototype есть в
 *   раскладке или в явном списке исключений (test/reference/forms/host-prototype.md).
 * - test/reference/forms/host-prototype.md – соответствие порядка, подписей и атрибутов.
 * - Эталон интерфейса для host prototype не снимается (`test/reference/ui/host-prototype-*.html`
 *   отсутствуют) – проверка подписей как подпоследовательности эталона не
 *   выполняется (см. test/reference/forms/host-prototype.md, «Строки формы, которых нет
 *   в схеме» и комментарий в describe ниже).
 * - Видимость: переключатель `custom_interfaces` (условие `if` схемы для
 *   `interfaces`) + «не более одной видимой строки на путь на вкладку».
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hostPrototypeLayout } from '../../src/core/forms/host-prototype.layout';
import { evaluateVisible } from '../../src/core/forms/visibility';
import type { FormRow, FormValue } from '../../src/contracts/view';

const ROOT = process.cwd();

interface SchemaNode {
  type: number;
  prefix?: string;
  rules?: Record<string, SchemaNode> | SchemaNode[];
}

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

function hostPrototypeSchemaLeaves(): Set<string> {
  const schema = JSON.parse(readFileSync(join(ROOT, 'schemas', '8.2.json'), 'utf8'));
  let node: unknown = schema;
  for (const key of [
    'rules',
    'hosts',
    'rules',
    'host',
    'rules',
    'discovery_rules',
    'rules',
    'discovery_rule',
    'rules',
    'host_prototypes',
    'rules',
    'host_prototype',
    'rules',
  ]) {
    node = (node as Record<string, unknown>)[key];
  }
  const fields = node as Record<string, SchemaNode>;
  return new Set(Object.entries(fields).flatMap(([key, child]) => collectLeaves(child, key)));
}

function rowCoveragePaths(rows: FormRow[]): string[] {
  const covered: string[] = [];
  const walkColumns = (columns: FormRow['columns'], basePath: string): void => {
    for (const column of columns ?? []) {
      if (!column.path) continue;
      const columnPath = `${basePath}.${column.path}`;
      if (column.control === 'table' && column.columns) {
        walkColumns(column.columns, columnPath);
      } else {
        covered.push(columnPath);
      }
    }
  };
  const walk = (rows: FormRow[]): void => {
    for (const row of rows) {
      if (row.control === 'table' && row.columns && row.path) {
        walkColumns(row.columns, row.path);
      } else if (row.path) {
        covered.push(row.path);
      }
    }
  };
  walk(rows);
  return covered;
}

function layoutCoveragePaths(): Set<string> {
  const covered = new Set<string>();
  for (const tab of hostPrototypeLayout.tabs) {
    for (const section of tab.sections) {
      for (const row of section.rows) {
        for (const p of rowCoveragePaths([row])) covered.add(p);
      }
    }
  }
  return covered;
}

const EXCLUDED_LEAVES: string[] = [];
const EXCLUDED_SUBTREES: string[] = [];

function isExcluded(leaf: string): boolean {
  return (
    EXCLUDED_LEAVES.includes(leaf) ||
    EXCLUDED_SUBTREES.some((prefix) => leaf === prefix || leaf.startsWith(`${prefix}.`))
  );
}

describe('host prototype layout — coverage of schema 8.2', () => {
  const leaves = hostPrototypeSchemaLeaves();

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
  const md = readFileSync(join(ROOT, 'test', 'reference', 'forms', 'host-prototype.md'), 'utf8');
  const tables = new Map<string, string[][]>();
  let current: string | null = null;
  for (const line of md.split('\n')) {
    const heading = line.match(/^## Вкладка\s+(.+)$/);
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

describe('host prototype layout — test/reference/forms/host-prototype.md conformance', () => {
  const tables = parseMdRowTables();

  it('documents the same tabs in the same order', () => {
    expect([...tables.keys()]).toEqual(hostPrototypeLayout.tabs.map((tab) => tab.label));
  });

  it('lists the same rows with the same attributes in the same order', () => {
    for (const tab of hostPrototypeLayout.tabs) {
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

describe('host prototype layout — R0 reference labels', () => {
  it.skip('label subsequence test is not applicable (no test/reference/ui/host-prototype-*.html)', () => {
    // R0-захват формы host prototype не снимается: эталона нет, проверка
    // подписей как подпоследовательности эталона невозможна. Дубликаты подписей
    // контролируются тестом соответствия test/reference/forms/host-prototype.md.
  });
});

const ALL_ROWS: { tab: string; row: FormRow }[] = hostPrototypeLayout.tabs.flatMap((tab) =>
  tab.sections.flatMap((section) => section.rows.map((row) => ({ tab: tab.label, row }))),
);

const ALWAYS_VISIBLE = ALL_ROWS.filter(({ row }) => row.visibleIf === undefined).map(
  ({ row }) => row.id,
);
const INTERFACES_ROW_ID = 'interfaces';

interface Scenario {
  name: string;
  values: Record<string, FormValue>;
  extra: string[];
}

const SCENARIOS: Scenario[] = [
  { name: 'default (inherited interfaces)', values: {}, extra: [] },
  {
    name: 'custom interfaces',
    values: { custom_interfaces: 'YES' },
    extra: [INTERFACES_ROW_ID],
  },
  {
    name: 'custom interfaces, SNMP v3 authPriv',
    values: {
      'custom_interfaces': 'YES',
      'interfaces.type': 'SNMP',
      'interfaces.details.version': 'SNMPV3',
      'interfaces.details.securitylevel': 'AUTHPRIV',
    },
    extra: [INTERFACES_ROW_ID],
  },
];

describe('host prototype layout — visibility by custom_interfaces', () => {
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
      for (const tab of hostPrototypeLayout.tabs) {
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
