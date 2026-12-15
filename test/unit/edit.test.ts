import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AstNode } from '../../docs/contracts/ast';
import type { EditOp, EditPath, EditValue } from '../../docs/contracts/edit';
import { parseYaml } from '../../src/core/parse/yaml';
import { applyEdits } from '../../src/core/edit';
import { validateDocumentCore } from '../../src/extension/diagnostics';

const SCHEMAS = join(process.cwd(), 'schemas');
const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');

const docker = readFileSync(join(CORPUS, '8.2', 'src', 'template_app_docker.yaml'), 'utf8');
const zbxServer = readFileSync(
  join(CORPUS, '8.2', 'src', 'template_app_zabbix_server.yaml'),
  'utf8',
);

const TPL = ['zabbix_export', 'templates', 0] as const;
const ITEM0 = [...TPL, 'items', 0] as const;

/** Ошибки валидатора (эталон V1/V2 в портированном виде) – только severity=error. */
function validatorErrors(text: string): string[] {
  const r = validateDocumentCore(text, SCHEMAS);
  return r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);
}

/** Скалярное значение по пути после разбора (undefined – пути нет). */
function valueAt(text: string, path: EditPath): EditValue | undefined {
  const { document } = parseYaml(text);
  let node: AstNode = document.root;
  for (const seg of path) {
    if (node.kind === 'mapping') {
      const e = node.entries.find((en) => String(en.key.value) === seg);
      if (!e) return undefined;
      node = e.value;
    } else if (node.kind === 'sequence') {
      if (typeof seg !== 'number' || seg >= node.items.length) return undefined;
      node = node.items[seg];
    } else {
      return undefined;
    }
  }
  return node.kind === 'scalar' ? node.value : undefined;
}

/** Диапазон скаляра по пути (для сверки минимальности замен). */
function scalarRangeAt(text: string, path: EditPath): { start: number; end: number } | null {
  const { document } = parseYaml(text);
  let node: AstNode = document.root;
  for (const seg of path) {
    if (node.kind === 'mapping') {
      const e = node.entries.find((en) => String(en.key.value) === seg);
      if (!e) return null;
      node = e.value;
    } else if (node.kind === 'sequence') {
      if (typeof seg !== 'number' || seg >= node.items.length) return null;
      node = node.items[seg];
    } else {
      return null;
    }
  }
  return node.kind === 'scalar' ? node.valueRange : null;
}

/** Индекс айтема с данным ключом в templates[0].items. */
function itemIndexByKey(text: string, key: string): number | null {
  const { document } = parseYaml(text);
  let node: AstNode = document.root;
  for (const seg of ['zabbix_export', 'templates', 0, 'items'] as EditPath) {
    if (node.kind === 'mapping') {
      const e = node.entries.find((en) => String(en.key.value) === seg);
      if (!e) return null;
      node = e.value;
    } else if (node.kind === 'sequence' && typeof seg === 'number') {
      node = node.items[seg];
    } else {
      return null;
    }
  }
  if (node.kind !== 'sequence') return null;
  for (let i = 0; i < node.items.length; i++) {
    const item = node.items[i];
    if (item.kind === 'mapping') {
      const e = item.entries.find((en) => String(en.key.value) === 'key');
      if (e && e.value.kind === 'scalar' && e.value.value === key) return i;
    }
  }
  return null;
}

function apply(text: string, ops: EditOp[], schemas = true) {
  return applyEdits(text, ops, schemas ? { schemasDir: SCHEMAS } : {});
}

const set = (path: EditPath, value: EditValue): EditOp => ({ kind: 'set', path, value });
const countOf = (text: string, sub: string) => text.split(sub).length - 1;
const remove = (path: EditPath): EditOp => ({ kind: 'remove', path });

describe('W1: изменение значения', () => {
  it('меняет скаляр в одинарных кавычках, сохраняя кавычки', () => {
    const r = apply(docker, [set([...TPL, 'name'], 'New Name')]);
    expect(r.skipped).toEqual([]);
    expect(r.replacements).toHaveLength(1);
    expect(r.text).toContain("      name: 'New Name'\n");
    expect(valueAt(r.text, [...TPL, 'name'])).toBe('New Name');
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('меняет plain-скаляр, не добавляя кавычек', () => {
    const r = apply(docker, [set([...ITEM0, 'key'], 'docker.new_key')]);
    expect(r.text).toContain('          key: docker.new_key\n');
    expect(valueAt(r.text, [...ITEM0, 'key'])).toBe('docker.new_key');
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('меняет константу в кавычках', () => {
    const r = apply(docker, [set([...TPL, 'wizard_ready'], 'NO')]);
    expect(r.text).toContain("      wizard_ready: 'NO'\n");
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('меняет многострочный блочный скаляр, сохраняя заголовок и отступы', () => {
    const r = apply(docker, [set([...TPL, 'description'], 'line1\nline2')]);
    expect(r.text).toContain('      description: |\n        line1\n        line2\n');
    expect(valueAt(r.text, [...TPL, 'description'])).toBe('line1\nline2');
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('меняет блочный скаляр на однострочный', () => {
    const r = apply(docker, [set([...TPL, 'description'], 'Short')]);
    expect(r.text).toContain('      description: |\n        Short\n');
    expect(valueAt(r.text, [...TPL, 'description'])).toBe('Short');
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('переходит из одинарных кавычек в двойные, когда значение не представимо в одинарных', () => {
    const r = apply(docker, [set([...TPL, 'name'], 'a\nb')]);
    expect(r.text).toContain('      name: "a\\nb"\n');
    expect(valueAt(r.text, [...TPL, 'name'])).toBe('a\nb');
  });

  it('кавычит новое значение, если оно не может быть plain', () => {
    const r = apply(docker, [set([...ITEM0, 'key'], 'Yes')]);
    expect(r.text).toContain("          key: 'Yes'\n");
    expect(valueAt(r.text, [...ITEM0, 'key'])).toBe('Yes');
  });

  it('заменяет контейнер списком и списком – контейнером', () => {
    const r = apply(docker, [
      set(
        [...ITEM0, 'tags'],
        [
          { tag: 'component', value: 'os' },
          { tag: 'env', value: 'test' },
        ],
      ),
    ]);
    expect(r.text).toContain(
      '          tags:\n            - tag: component\n              value: os\n            - tag: env\n              value: test\n',
    );
    expect(validatorErrors(r.text)).toEqual([]);

    const r2 = apply(docker, [set([...ITEM0, 'tags'], 'flat')]);
    expect(r2.text).toContain('          tags: flat\n');
    expect(parseYaml(r2.text).errors).toEqual([]);
  });

  it('заменяет пустой контейнер на [] / {}', () => {
    const r = apply(docker, [set([...ITEM0, 'tags'], [])]);
    expect(r.text).toContain('          tags: []\n');
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('равенство текущему значению – no-op', () => {
    const r = apply(docker, [set([...TPL, 'name'], 'Docker by Zabbix agent 2')]);
    expect(r.replacements).toEqual([]);
    expect(r.text).toBe(docker);
  });
});

describe('W1: добавление', () => {
  it('ставит новый ключ в порядок экспорта Zabbix (между key и value_type)', () => {
    const r = apply(docker, [set([...ITEM0, 'history'], '7d')]);
    expect(r.skipped).toEqual([]);
    expect(r.text).toContain(
      '          key: docker.architecture\n          history: 7d\n          value_type: CHAR\n',
    );
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('ставит description перед preprocessing (первый сосед с большим индексом)', () => {
    const r = apply(docker, [set([...ITEM0, 'description'], 'Test description')]);
    expect(r.text).toContain(
      "          value_type: CHAR\n          description: 'Test description'\n          preprocessing:\n",
    );
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('ставит status после value_type', () => {
    const r = apply(docker, [set([...ITEM0, 'status'], 'DISABLED')]);
    expect(r.text).toContain(
      '          value_type: CHAR\n          status: DISABLED\n          preprocessing:\n',
    );
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('не записывает дефолт схемы, если тега не было', () => {
    for (const [key, value] of [
      ['status', 'ENABLED'],
      ['history', '31d'],
      ['description', ''],
    ] as const) {
      const r = apply(docker, [set([...ITEM0, key], value)]);
      expect(r.skipped).toEqual([{ path: [...ITEM0, key], reason: 'default-value' }]);
      expect(r.replacements).toEqual([]);
      expect(r.text).toBe(docker);
    }
  });

  it('записывает ненулевой дефолт', () => {
    const r = apply(docker, [set([...ITEM0, 'history'], '7d')]);
    expect(r.text).toContain('          history: 7d\n');
  });

  it('без схемы добавляет ключ в конец mapping', () => {
    const r = apply(docker, [set([...ITEM0, 'description'], 'Appended')], false);
    expect(r.text).toContain('          tags:\n');
    const tagsIdx = r.text.indexOf('          tags:\n');
    const descIdx = r.text.indexOf('          description: Appended\n');
    expect(descIdx).toBeGreaterThan(tagsIdx);
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('добавляет элемент в конец последовательности с отступом дефиса', () => {
    const r = apply(docker, [set([...ITEM0, 'tags', 1], { tag: 'os', value: 'linux' })]);
    expect(r.text).toContain(
      '            - tag: component\n              value: os\n            - tag: os\n              value: linux\n',
    );
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('вставляет новый ключ над блоком комментариев – комментарий остаётся при записи', () => {
    const text = [
      'zabbix_export:',
      "  version: '8.2'",
      '  templates:',
      '    - uuid: 00000000000000000000000000000000',
      '      template: T',
      '      name: T',
      '      type: ZABBIX_ACTIVE',
      '      key: t.key',
      '      value_type: CHAR',
      '      # component tag',
      '      tags:',
      '        - tag: component',
      '          value: os',
      '',
    ].join('\n');
    const r = applyEdits(text, [set(['zabbix_export', 'templates', 0, 'description'], 'D')], {
      schemasDir: SCHEMAS,
    });
    expect(r.text).toContain('      description: D\n      # component tag\n      tags:\n');
  });

  it('ключ вне схемы добавляется в конец', () => {
    const r = apply(docker, [set([...ITEM0, 'foo'], 'bar')]);
    const tagsIdx = r.text.indexOf('          tags:\n');
    const fooIdx = r.text.indexOf('          foo: bar\n');
    expect(fooIdx).toBeGreaterThan(tagsIdx);
    expect(parseYaml(r.text).errors).toEqual([]);
  });
});

describe('W1: удаление', () => {
  it('удаляет запись с блочным значением целиком', () => {
    const r = apply(docker, [remove([...TPL, 'description'])]);
    expect(r.skipped).toEqual([]);
    expect(r.text).not.toContain('Get Docker engine metrics');
    expect(r.text).toContain("      wizard_ready: 'YES'\n");
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('удаляет элемент последовательности (второй шаг препроцессинга)', () => {
    const r = apply(docker, [remove([...ITEM0, 'preprocessing', 1])]);
    expect(countOf(r.text, 'DISCARD_UNCHANGED_HEARTBEAT')).toBe(
      countOf(docker, 'DISCARD_UNCHANGED_HEARTBEAT') - 1,
    );
    expect(r.text).toContain('JSONPATH');
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('удаляет контейнер (теги айтема)', () => {
    const r = apply(docker, [remove([...ITEM0, 'tags'])]);
    expect(countOf(r.text, 'value: os')).toBe(countOf(docker, 'value: os') - 1);
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('удаляет первый ключ компактного элемента, оставляя дефис', () => {
    const r = apply(docker, [remove([...ITEM0, 'tags', 0, 'tag'])]);
    expect(r.text).toContain('            -\n              value: os\n');
    const parsed = parseYaml(r.text);
    expect(parsed.errors).toEqual([]);
    expect(valueAt(r.text, [...ITEM0, 'tags', 0, 'value'])).toBe('os');
  });

  it('не трогает соседние строки', () => {
    const r = apply(docker, [remove([...ITEM0, 'key'])]);
    const before = docker.split('\n');
    const after = r.text.split('\n');
    expect(after).toHaveLength(before.length - 1);
    const keyLine = before.findIndex((l) => l === '          key: docker.architecture');
    expect(after[keyLine]).toBe(before[keyLine + 1]);
  });
});

describe('W1: минимальность diff', () => {
  it('замена скаляра затрагивает ровно диапазон значения', () => {
    const path = [...ITEM0, 'key'];
    const r = apply(docker, [set(path, 'docker.renamed')]);
    expect(r.replacements).toHaveLength(1);
    const rep = r.replacements[0];
    expect(rep.range).toEqual(scalarRangeAt(docker, path));
    expect(r.text).toBe(
      docker.slice(0, rep.range.start) + rep.newText + docker.slice(rep.range.end),
    );
    expect(r.text.split('\n')).toHaveLength(docker.split('\n').length);
  });

  it('добавление ключа – ровно одна вставленная строка', () => {
    const r = apply(docker, [set([...ITEM0, 'history'], '7d')]);
    expect(r.replacements).toHaveLength(1);
    const rep = r.replacements[0];
    expect(rep.range.start).toBe(rep.range.end);
    expect(r.text).toBe(
      docker.slice(0, rep.range.start) + rep.newText + docker.slice(rep.range.end),
    );
    expect(r.text.split('\n')).toHaveLength(docker.split('\n').length + 1);
  });

  it('удаление блочной записи – ровно строки этой записи', () => {
    const r = apply(docker, [remove([...TPL, 'description'])]);
    expect(r.replacements).toHaveLength(1);
    const rep = r.replacements[0];
    expect(r.text).toBe(docker.slice(0, rep.range.start) + docker.slice(rep.range.end));
    const removed = docker.slice(rep.range.start, rep.range.end).split('\n');
    expect(removed[0]).toBe('      description: |');
    // slice оканчивается переводом строки – последний элемент '' фантомный.
    const removedLines = removed[removed.length - 1] === '' ? removed.length - 1 : removed.length;
    expect(r.text.split('\n')).toHaveLength(docker.split('\n').length - removedLines);
  });

  it('комментарии в других строках сохраняются байт в байт', () => {
    const text = docker.replace(
      "      name: 'Docker by Zabbix agent 2'",
      "      # header comment\n      name: 'Docker by Zabbix agent 2'  # trailing",
    );
    const r = apply(text, [set([...TPL, 'name'], 'New Name')]);
    expect(r.text).toContain('      # header comment\n');
    expect(r.text).toContain("      name: 'New Name'  # trailing\n");
  });
});

describe('W1: CRLF', () => {
  const crlf = docker.replace(/\n/g, '\r\n');

  it('меняет значение, не трогая переводы строк', () => {
    const r = apply(crlf, [set([...TPL, 'name'], 'New Name')]);
    expect(r.text).toContain("      name: 'New Name'\r\n");
    expect(validatorErrors(r.text)).toEqual([]);
  });

  it('вставляет новые строки с CRLF', () => {
    const r = apply(crlf, [set([...ITEM0, 'history'], '7d')]);
    expect(r.text).toContain('          history: 7d\r\n');
    expect(validatorErrors(r.text)).toEqual([]);
  });
});

describe('W1: ошибки и пропуска', () => {
  it('битый документ – все операции пропущены, текст не изменён', () => {
    const broken = "zabbix_export:\n  version: '8.2'\n  bad: [unclosed\n";
    const r = apply(broken, [set([...TPL, 'name'], 'X'), remove([...TPL, 'name'])]);
    expect(r.text).toBe(broken);
    expect(r.replacements).toEqual([]);
    expect(r.skipped).toHaveLength(2);
    expect(r.skipped.every((s) => s.reason === 'parse-error')).toBe(true);
  });

  it('отсутствующий ключ посередине пути – not-found', () => {
    const r = apply(docker, [set(['zabbix_export', 'nope', 'x'], 1)]);
    expect(r.skipped).toEqual([{ path: ['zabbix_export', 'nope', 'x'], reason: 'not-found' }]);
    expect(r.text).toBe(docker);
  });

  it('строковый сегмент для последовательности – type-mismatch', () => {
    const r = apply(docker, [set(['zabbix_export', 'templates', 'x'], 1)]);
    expect(r.skipped[0].reason).toBe('type-mismatch');
  });

  it('индекс за пределами последовательности – out-of-range', () => {
    const r = apply(docker, [set(['zabbix_export', 'templates', 5, 'name'], 'X')]);
    expect(r.skipped[0].reason).toBe('out-of-range');
  });

  it('пересечение с уже применённой операцией – conflict', () => {
    const r = apply(docker, [set([...TPL, 'name'], 'A'), remove([...TPL, 'name'])]);
    expect(r.replacements).toHaveLength(1);
    expect(r.skipped).toEqual([{ path: [...TPL, 'name'], reason: 'conflict' }]);
  });

  it('удаление отсутствующего ключа – not-found', () => {
    const r = apply(docker, [remove([...ITEM0, 'nope'])]);
    expect(r.skipped[0].reason).toBe('not-found');
    expect(r.text).toBe(docker);
  });
});

describe('W1: round-trip и эталон', () => {
  it('комплексная правка: изменение + добавление + удаление проходит эталон', () => {
    const ops: EditOp[] = [
      set([...TPL, 'name'], 'Docker renamed'),
      set([...ITEM0, 'description'], 'Added description'),
      set([...ITEM0, 'tags', 1], { tag: 'os', value: 'linux' }),
      remove([...ITEM0, 'preprocessing', 1]),
    ];
    const r = apply(docker, ops);
    expect(r.skipped).toEqual([]);
    expect(parseYaml(r.text).errors).toEqual([]);
    expect(validatorErrors(r.text)).toEqual([]);
    expect(valueAt(r.text, [...TPL, 'name'])).toBe('Docker renamed');
    expect(valueAt(r.text, [...ITEM0, 'description'])).toBe('Added description');
    expect(valueAt(r.text, [...ITEM0, 'tags', 1, 'value'])).toBe('linux');
    expect(countOf(r.text, 'DISCARD_UNCHANGED_HEARTBEAT')).toBe(
      countOf(docker, 'DISCARD_UNCHANGED_HEARTBEAT') - 1,
    );
  });

  it('правка на фикстурах всех версий корпуса сохраняет валидность', () => {
    for (const version of ['6.0', '7.0', '7.4', '8.0', '8.2']) {
      const text = readFileSync(join(CORPUS, version, 'src', 'template_os_linux.yaml'), 'utf8');
      const r = apply(text, [set([...TPL, 'name'], 'Renamed template')]);
      expect(r.skipped, version).toEqual([]);
      expect(validatorErrors(r.text), version).toEqual([]);
    }
  });

  it('zabbix_server: удаление units и смена key проходят эталон', () => {
    const idx = itemIndexByKey(zbxServer, 'preprocessing_throughput_direct');
    expect(idx).not.toBeNull();
    const item = ['zabbix_export', 'templates', 0, 'items', idx] as EditPath;
    const r = apply(zbxServer, [
      set([...item, 'key'], 'preprocessing_throughput_direct_v2'),
      remove([...item, 'units']),
    ]);
    expect(r.skipped).toEqual([]);
    expect(validatorErrors(r.text)).toEqual([]);
  });
});

describe('W1: flow-контейнеры', () => {
  const flowText = [
    'zabbix_export:',
    "  version: '8.2'",
    '  templates:',
    '    - uuid: 00000000000000000000000000000000',
    '      template: T',
    '      name: T',
    '      tags: [{ tag: component, value: os }]',
    '',
  ].join('\n');

  it('заменяет flow-список целиком', () => {
    const r = applyEdits(flowText, [
      set(['zabbix_export', 'templates', 0, 'tags'], [{ tag: 'a', value: 'b' }]),
    ]);
    expect(r.text).toContain('tags: [{ tag: a, value: b }]');
    expect(parseYaml(r.text).errors).toEqual([]);
  });

  it('добавляет и удаляет элемент flow-списка перезаписью', () => {
    const added = applyEdits(flowText, [
      set(['zabbix_export', 'templates', 0, 'tags', 1], { tag: 'c', value: 'd' }),
    ]);
    expect(added.text).toContain('tags: [{ tag: component, value: os }, { tag: c, value: d }]');
    const removed = applyEdits(added.text, [remove(['zabbix_export', 'templates', 0, 'tags', 0])]);
    expect(removed.text).toContain('tags: [{ tag: c, value: d }]');
    expect(parseYaml(removed.text).errors).toEqual([]);
  });
});
