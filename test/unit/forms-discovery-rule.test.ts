/**
 * Тесты раскладки формы Discovery rule / Discovery prototype (карточка,
 * сессия Y5).
 *
 * Источники проверки:
 * - schemas/8.2.json – покрытие: каждое поле схемы есть в раскладке или в
 *   явном списке исключений (test/reference/forms/discovery-rule.md, раздел «Поля схемы
 *   без строки»). Пути – относительные корня объекта правила обнаружения.
 * - test/reference/forms/discovery-rule.md – соответствие порядка, подписей и атрибутов
 *   строк (все вкладки базового вида; прототип – отдельная секция md).
 * - test/reference/ui/discovery-rule.html – подписи строк как
 *   подпоследовательность (только для базового вида; для прототипа эталона нет).
 * - CItemData::fieldSwitchingConfiguration(['is_discovery_rule' => true]) (PHP)
 *   и условия `if` схемы 8.2 – матрица видимости по типам.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  discoveryRuleLayout,
  discoveryPrototypeLayout,
} from '../../src/core/forms/discovery-rule.layout';
import { evaluateVisible } from '../../src/core/forms/visibility';
import type { FormLayout, FormRow, FormValue, TableColumn } from '../../src/contracts/view';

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

function discoveryRuleSchemaLeaves(): Set<string> {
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
  ]) {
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

function layoutCoveragePaths(layout: FormLayout): Set<string> {
  const covered = new Set<string>();
  for (const tab of layout.tabs) {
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

// Явный список исключений из test/reference/forms/discovery-rule.md («Поля схемы без
// строки»). `discover` исключается только у базового вида: чекбокс «Discover»
// в PHP только у прототипа (lldrule.edit.prototype.tab.php), а в схеме поле
// есть лишь при parent_discovery_rule.
const EXCLUDED_LEAVES = [
  'interface_ref',
  'parent_discovery_rule.key',
  'lifetime_type',
  'enabled_lifetime_type',
  'overrides.step',
  'query.filter.conditions.formulaid',
];
const BASE_EXCLUDED_LEAVES = [...EXCLUDED_LEAVES, 'discover'];
const EXCLUDED_SUBTREES = [
  'item_prototypes',
  'trigger_prototypes',
  'host_prototypes',
  'graph_prototypes',
];

function isExcluded(leaf: string, excludedLeaves: string[]): boolean {
  return (
    excludedLeaves.includes(leaf) ||
    EXCLUDED_SUBTREES.some((prefix) => leaf === prefix || leaf.startsWith(`${prefix}.`))
  );
}

describe('discovery-rule layout — coverage of schema 8.2', () => {
  const leaves = discoveryRuleSchemaLeaves();

  it('has every schema field in the layout or in the exclusion list', () => {
    const covered = layoutCoveragePaths(discoveryRuleLayout);
    const uncovered = [...leaves].filter(
      (leaf) => !covered.has(leaf) && !isExcluded(leaf, BASE_EXCLUDED_LEAVES),
    );
    expect(uncovered).toEqual([]);
  });

  it('has no invented paths outside the schema', () => {
    const invented = [...layoutCoveragePaths(discoveryRuleLayout)].filter(
      (path) => !leaves.has(path),
    );
    expect(invented).toEqual([]);
  });

  it('has no stale exclusions', () => {
    for (const leaf of BASE_EXCLUDED_LEAVES) {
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

describe('discovery-prototype layout — coverage of schema 8.2', () => {
  const leaves = discoveryRuleSchemaLeaves();

  it('has every schema field in the layout or in the exclusion list', () => {
    const covered = layoutCoveragePaths(discoveryPrototypeLayout);
    const uncovered = [...leaves].filter(
      (leaf) => !covered.has(leaf) && !isExcluded(leaf, EXCLUDED_LEAVES),
    );
    expect(uncovered).toEqual([]);
  });

  it('has no invented paths outside the schema', () => {
    const invented = [...layoutCoveragePaths(discoveryPrototypeLayout)].filter(
      (path) => !leaves.has(path),
    );
    expect(invented).toEqual([]);
  });
});

function parseMdRowTables(): Map<string, string[][]> {
  const md = readFileSync(join(ROOT, 'test', 'reference', 'forms', 'discovery-rule.md'), 'utf8');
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

describe('discovery-rule layout — test/reference/forms/discovery-rule.md conformance', () => {
  const tables = parseMdRowTables();

  it('documents the same tabs in the same order', () => {
    expect([...tables.keys()]).toEqual(discoveryRuleLayout.tabs.map((tab) => tab.label));
  });

  it('lists the same rows with the same attributes in the same order', () => {
    for (const tab of discoveryRuleLayout.tabs) {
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

describe('discovery-prototype layout — structure and docs', () => {
  it('prototype rows equal base rows except status label and discover row', () => {
    const baseTab = discoveryRuleLayout.tabs[0]!;
    const protoTab = discoveryPrototypeLayout.tabs[0]!;
    expect(protoTab.label).toBe('Discovery prototype');
    expect(baseTab.label).toBe('Discovery rule');
    const baseRows = baseTab.sections[0]!.rows;
    const protoRows = protoTab.sections[0]!.rows;
    expect(protoRows.length).toBe(baseRows.length + 1);
    expect(protoRows[protoRows.length - 1]!.id).toBe('discover');
    baseRows.forEach((row, index) => {
      const protoRow = protoRows[index]!;
      expect(protoRow.id).toBe(row.id);
      expect(protoRow.path).toBe(row.path);
      expect(protoRow.control).toBe(row.control);
      expect(protoRow.label).toBe(row.id === 'status' ? 'Create enabled' : row.label);
    });
    for (let index = 1; index < discoveryRuleLayout.tabs.length; index++) {
      const baseOther = discoveryRuleLayout.tabs[index]!;
      const protoOther = discoveryPrototypeLayout.tabs[index]!;
      expect(protoOther.label).toBe(baseOther.label);
      expect(protoOther.sections.flatMap((s) => s.rows.map((r) => r.id))).toEqual(
        baseOther.sections.flatMap((s) => s.rows.map((r) => r.id)),
      );
    }
  });

  it('documents the discover row in the prototype section of the md', () => {
    const md = readFileSync(join(ROOT, 'test', 'reference', 'forms', 'discovery-rule.md'), 'utf8');
    const section = md.split('## Discovery prototype')[1] ?? '';
    const row = section
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      )
      .find((cells) => /^\d+$/.test(cells[0] ?? ''));
    expect(row, 'prototype table row in md').toBeDefined();
    const discoverRow = discoveryPrototypeLayout.tabs[0]!.sections[0]!.rows.find(
      (r) => r.id === 'discover',
    )!;
    expect(row![1]).toBe(discoverRow.id);
    expect(row![2]).toBe(discoverRow.label);
    expect(row![3]).toBe(discoverRow.path);
    expect(row![4]).toBe(discoverRow.control);
    expect(row![7]).toBe(discoverRow.since);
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

describe('discovery-rule layout — R0 reference labels', () => {
  const refHtml = readFileSync(
    join(ROOT, 'test', 'reference', 'ui', 'discovery-rule.html'),
    'utf8',
  );
  const refLabels = extractLabels(refHtml);

  it('captured the discovery rule form at all', () => {
    expect(refLabels).toContain('Name');
    expect(refLabels).toContain('Preprocessing steps');
  });

  it('keeps every non-empty row label as an ordered subsequence of the reference', () => {
    for (const tab of discoveryRuleLayout.tabs) {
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

const ALL_ROWS: { tab: string; row: FormRow }[] = discoveryRuleLayout.tabs.flatMap((tab) =>
  tab.sections.flatMap((section) => section.rows.map((row) => ({ tab: tab.label, row }))),
);

const ALWAYS_VISIBLE: string[] = ALL_ROWS.filter(({ row }) => row.visibleIf === undefined).map(
  ({ row }) => row.id,
);

const HTTP_ROWS = [
  'url',
  'query_fields',
  'request_method',
  'post_type',
  'posts',
  'headers',
  'status_codes',
  'follow_redirects',
  'retrieve_mode',
  'output_format',
  'http_proxy',
  'http_authtype',
  'verify_peer',
  'verify_host',
  'ssl_cert_file',
  'ssl_key_file',
  'ssl_key_password',
  'allow_traps',
  'delay',
  'timeout',
];

const TELEMETRY_ROWS = [
  'signal_type',
  'columns',
  'aggregated_columns',
  'evaltype',
  'query_formula',
  'conditions',
  'time_shift',
  'lookback_limit',
  'granularity',
  'delay',
  'timeout',
];

interface Scenario {
  name: string;
  values: Record<string, FormValue>;
  extra: string[];
}

const byType = (type: string): Record<string, FormValue> => ({ type });

const SCENARIOS: Scenario[] = [
  { name: 'Zabbix agent', values: byType('ZABBIX_PASSIVE'), extra: ['delay', 'timeout'] },
  { name: 'Zabbix agent (active)', values: byType('ZABBIX_ACTIVE'), extra: ['delay', 'timeout'] },
  {
    name: 'Simple check',
    values: byType('SIMPLE'),
    extra: ['delay', 'timeout', 'username', 'password'],
  },
  { name: 'SNMP agent', values: byType('SNMP_AGENT'), extra: ['snmp_oid', 'delay', 'timeout'] },
  { name: 'SNMP trap', values: byType('SNMP_TRAP'), extra: [] },
  { name: 'Zabbix internal', values: byType('INTERNAL'), extra: ['delay'] },
  { name: 'Zabbix trapper', values: byType('TRAP'), extra: ['allowed_hosts'] },
  { name: 'External check', values: byType('EXTERNAL'), extra: ['delay', 'timeout'] },
  {
    name: 'Database monitor',
    values: byType('ODBC'),
    extra: ['delay', 'timeout', 'username', 'password', 'sql_query'],
  },
  { name: 'IPMI agent', values: byType('IPMI'), extra: ['ipmi_sensor', 'delay'] },
  {
    name: 'SSH agent (password)',
    values: { ...byType('SSH'), authtype: 'PASSWORD' },
    extra: ['authtype', 'username', 'executed_script', 'delay', 'timeout', 'password'],
  },
  {
    name: 'SSH agent (public key)',
    values: { ...byType('SSH'), authtype: 'PUBLIC_KEY' },
    extra: [
      'authtype',
      'username',
      'executed_script',
      'delay',
      'timeout',
      'publickey',
      'privatekey',
      'passphrase',
    ],
  },
  {
    name: 'TELNET agent',
    values: byType('TELNET'),
    extra: ['username', 'password', 'executed_script', 'delay', 'timeout'],
  },
  { name: 'Calculated', values: byType('CALCULATED'), extra: ['delay'] },
  {
    name: 'JMX agent',
    values: byType('JMX'),
    extra: ['jmx_endpoint', 'username', 'password', 'delay'],
  },
  {
    name: 'HTTP agent (no auth, no trapping)',
    values: { ...byType('HTTP_AGENT'), authtype: 'NONE', allow_traps: 'NO' },
    extra: HTTP_ROWS,
  },
  {
    name: 'HTTP agent (basic auth, trapping)',
    values: { ...byType('HTTP_AGENT'), authtype: 'BASIC', allow_traps: 'YES' },
    extra: [...HTTP_ROWS, 'http_username', 'http_password', 'allowed_hosts'],
  },
  { name: 'Dependent item', values: byType('DEPENDENT'), extra: ['master_item'] },
  {
    name: 'Script',
    values: byType('SCRIPT'),
    extra: ['parameters', 'script', 'delay', 'timeout'],
  },
  {
    name: 'Browser',
    values: byType('BROWSER'),
    extra: ['parameters', 'browser_script', 'delay', 'timeout'],
  },
  {
    name: 'Telemetry query (traces)',
    values: {
      ...byType('TELEMETRY_QUERY'),
      'query.signal_type': 'TRACES',
      'query.filter.evaltype': 'AND_OR',
    },
    extra: TELEMETRY_ROWS,
  },
  {
    name: 'Telemetry query (metrics, formula)',
    values: {
      ...byType('TELEMETRY_QUERY'),
      'query.signal_type': 'METRICS',
      'query.filter.evaltype': 'FORMULA',
    },
    extra: [...TELEMETRY_ROWS, 'metric_points'],
  },
];

describe('discovery-rule layout — visibility by type', () => {
  it('covers every type option with a scenario', () => {
    const typeRow = ALL_ROWS.find(({ row }) => row.id === 'type')?.row;
    const typeOptions = (typeRow?.options ?? []).map((option) => option.value);
    const scenarioTypes = new Set(SCENARIOS.map((scenario) => scenario.values.type));
    for (const value of typeOptions) {
      expect(scenarioTypes.has(value), `type ${value} has no scenario`).toBe(true);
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
      for (const tab of discoveryRuleLayout.tabs) {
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
