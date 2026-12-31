/**
 * Тесты раскладки формы Item (карточка, первая сессия).
 *
 * Источники проверки:
 * - schemas/8.2.json – покрытие: каждое поле схемы есть в раскладке или в
 *   явном списке исключений (test/reference/forms/item.md, раздел «Поля схемы без строки»).
 * - test/reference/forms/item.md – соответствие порядка, подписей и атрибутов строк.
 * - test/reference/ui/item-Item.html – подписи строк как подпоследовательность.
 * - CItemData::fieldSwitchingConfiguration() (PHP) и условия `if` схемы 8.2 –
 *   матрица видимости по типам. Справочник test/reference/ui/visibility/item.json
 *   непригоден (одинаковые строки для всех типов).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { itemLayout } from '../../src/core/forms/item.layout';
import { evaluateVisible } from '../../src/core/forms/visibility';
import type { FormRow, FormValue, VisibleCondition } from '../../src/contracts/view';

const ROOT = process.cwd();

describe('evaluateVisible', () => {
  it('shows a row without a condition', () => {
    expect(evaluateVisible(undefined, {})).toBe(true);
  });

  it('compares eq/ne/in/notIn against scalar values', () => {
    const values: Record<string, FormValue> = { type: 'SSH', authtype: 'PASSWORD', count: 2 };
    expect(evaluateVisible({ field: 'type', eq: 'SSH' }, values)).toBe(true);
    expect(evaluateVisible({ field: 'type', ne: 'SSH' }, values)).toBe(false);
    expect(evaluateVisible({ field: 'type', in: ['SSH', 'JMX'] }, values)).toBe(true);
    expect(evaluateVisible({ field: 'type', notIn: ['SSH'] }, values)).toBe(false);
    expect(evaluateVisible({ field: 'missing', eq: 'x' }, values)).toBe(false);
    expect(evaluateVisible({ field: 'count', eq: '2' }, values)).toBe(true);
  });

  it('checks field existence', () => {
    expect(evaluateVisible({ field: 'type', exists: true }, { type: 'SSH' })).toBe(true);
    expect(evaluateVisible({ field: 'type', exists: false }, { type: 'SSH' })).toBe(false);
    expect(evaluateVisible({ field: 'x', exists: false }, {})).toBe(true);
  });

  it('combines all/any/not', () => {
    const values: Record<string, FormValue> = { type: 'HTTP_AGENT', authtype: 'BASIC' };
    const credentials: VisibleCondition = {
      all: [
        { field: 'type', eq: 'HTTP_AGENT' },
        { field: 'authtype', in: ['BASIC', 'DIGEST'] },
      ],
    };
    expect(evaluateVisible(credentials, values)).toBe(true);
    expect(
      evaluateVisible(
        {
          any: [
            { field: 'type', eq: 'JMX' },
            { field: 'authtype', eq: 'BASIC' },
          ],
        },
        values,
      ),
    ).toBe(true);
    expect(evaluateVisible({ not: { field: 'type', eq: 'JMX' } }, values)).toBe(true);
  });
});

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

function itemSchemaLeaves(): Set<string> {
  const schema = JSON.parse(readFileSync(join(ROOT, 'schemas', '8.2.json'), 'utf8'));
  let node: unknown = schema;
  for (const key of [
    'rules',
    'hosts',
    'rules',
    'host',
    'rules',
    'items',
    'rules',
    'item',
    'rules',
  ]) {
    node = (node as Record<string, unknown>)[key];
  }
  const fields = node as Record<string, SchemaNode>;
  return new Set(Object.entries(fields).flatMap(([key, child]) => collectLeaves(child, key)));
}

function layoutCoveragePaths(): Set<string> {
  const covered = new Set<string>();
  for (const tab of itemLayout.tabs) {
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

// Явный список исключений из test/reference/forms/item.md («Поля схемы без строки»).
const EXCLUDED_LEAVES = ['interface_ref', 'query.filter.conditions.formulaid'];
const EXCLUDED_SUBTREES = ['triggers'];

function isExcluded(leaf: string): boolean {
  return (
    EXCLUDED_LEAVES.includes(leaf) ||
    EXCLUDED_SUBTREES.some((prefix) => leaf === prefix || leaf.startsWith(`${prefix}.`))
  );
}

describe('item layout — coverage of schema 8.2', () => {
  const leaves = itemSchemaLeaves();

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
  const md = readFileSync(join(ROOT, 'test', 'reference', 'forms', 'item.md'), 'utf8');
  const tables = new Map<string, string[][]>();
  let current: string | null = null;
  for (const line of md.split('\n')) {
    const heading = line.match(/^## Вкладка (\S+)/);
    if (heading) {
      current = heading[1];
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

describe('item layout — test/reference/forms/item.md conformance', () => {
  const tables = parseMdRowTables();

  it('documents the same tabs in the same order', () => {
    expect([...tables.keys()]).toEqual(itemLayout.tabs.map((tab) => tab.label));
  });

  it('lists the same rows with the same attributes in the same order', () => {
    for (const tab of itemLayout.tabs) {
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

describe('item layout — R0 reference labels', () => {
  const refHtml = readFileSync(join(ROOT, 'test', 'reference', 'ui', 'item-Item.html'), 'utf8');
  const refLabels = extractLabels(refHtml);

  it('captured the item form at all', () => {
    expect(refLabels).toContain('Name');
    expect(refLabels).toContain('Preprocessing steps');
  });

  it('keeps every non-empty row label as an ordered subsequence of the reference', () => {
    for (const tab of itemLayout.tabs) {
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

const ALL_ROWS: { tab: string; row: FormRow }[] = itemLayout.tabs.flatMap((tab) =>
  tab.sections.flatMap((section) => section.rows.map((row) => ({ tab: tab.label, row }))),
);

// Строки без visibleIf и строки value_type=UNSIGNED (фикс в сценариях).
const ALWAYS_VISIBLE = [
  'name',
  'type',
  'key',
  'value_type',
  'history',
  'description',
  'status',
  'tags',
  'preprocessing',
  'preprocessing_value_type',
];
const UNSIGNED_VALUE_TYPE_ROWS = ['units', 'trends', 'valuemap', 'inventory_link'];

// HTTP_AGENT: for_type switcher (PHP) = условие if схемы.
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

// TELEMETRY_QUERY: for_type switcher (PHP) = условие if схемы.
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

const byType = (type: string): Record<string, FormValue> => ({ type, value_type: 'UNSIGNED' });

/*
 * Матрица видимости: CItemData::fieldSwitchingConfiguration() (for_type,
 * for_authtype, for_http_auth_type, for_traps) + условия `if` схемы 8.2.
 * value_type зафиксирован как UNSIGNED; SSH/HTTP/telemetry – по ключевым
 * вариантам вторичных полей.
 */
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
  { name: 'Calculated', values: byType('CALCULATED'), extra: ['formula', 'delay'] },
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
  { name: 'Script', values: byType('SCRIPT'), extra: ['parameters', 'script', 'delay', 'timeout'] },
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

describe('item layout — visibility by type', () => {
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
      const expectedIds = new Set([
        ...ALWAYS_VISIBLE,
        ...UNSIGNED_VALUE_TYPE_ROWS,
        ...scenario.extra,
      ]);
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
      for (const tab of itemLayout.tabs) {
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
