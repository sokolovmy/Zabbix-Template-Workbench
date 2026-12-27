/**
 * Эталонные шаблоны «со всеми фичами»: чтение, формы, правка, удаление
 * (`compat/check`) и добавление строки в каждую таблицу.
 * С `ZBX=<каталог с ui/ той же версии>` результат добавления проверяет сам Zabbix.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planDeletion } from '../../src/core/delete';
import { applyEdits } from '../../src/core/edit';
import { legacyLayout, legacyOps, locateNode } from '../../src/core/form/legacy';
import { formKindForNodeKind, layoutForKind } from '../../src/core/form/layouts';
import { buildValues } from '../../src/core/form/locate';
import { prepareLayout } from '../../src/core/form/prepare';
import { buildModel } from '../../src/core/model/model';
import { check } from '../compat/check';

const schemasDir = path.resolve(__dirname, '../../schemas');
const versions = fs
  .readdirSync(__dirname, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);

/** Сообщение Zabbix об ошибке или `null`, если файл принят. */
function zabbixError(text: string): string | null {
  if (!process.env['ZBX']) return null;
  const file = path.join(os.tmpdir(), `golden-${process.pid}.xml`);
  fs.writeFileSync(file, text);
  try {
    execFileSync('php', [path.join(__dirname, 'validate.php'), file], { encoding: 'utf8' });
    return null;
  } catch (error) {
    return String((error as { stdout: string }).stdout).trim();
  }
}

/** `GOLDEN_OUT=<каталог>`: сохранить результаты действий для импорта в Zabbix. */
let dumped = 0;
function dump(what: string, text: string): void {
  const dir = process.env['GOLDEN_OUT'];
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const name = `${String(++dumped).padStart(3, '0')}-${what.replace(/[^\w.-]+/g, '_')}.xml`;
  fs.writeFileSync(path.join(dir, name), text);
}

/** Добавить строку (копию последней с новыми именами) в каждую таблицу. */
function additions(text: string, version: string): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const node of buildModel(text, schemasDir, 'xml').nodes.values()) {
    const kind = formKindForNodeKind(node.kind);
    if (kind === null || node.kind === 'lld' || node.kind.endsWith('root') || seen.has(node.kind)) {
      continue;
    }
    seen.add(node.kind);
    const located = locateNode(text, node.id, version)!;
    const layout = prepareLayout(
      legacyLayout(layoutForKind(kind)!, version),
      text,
      node.id,
      version,
    );
    const values = buildValues(layout, located.value);
    for (const [field, list] of Object.entries(values)) {
      const rows = layout.tabs.flatMap((t) => t.sections.flatMap((s) => s.rows));
      if (!Array.isArray(list) || list.length === 0 || !rows.some((r) => r.path === field)) continue;
      const copy = structuredClone(list.at(-1)) as Record<string, unknown>;
      for (const key of ['name', 'tag', 'macro', 'key', 'value']) {
        if (typeof copy?.[key] === 'string' && key !== 'value') {
          copy[key] = key === 'macro' ? '{$ADDED}' : 'added';
        }
      }
      const next = [...list, copy];
      const ops = legacyOps(
        text,
        located,
        [{ kind: 'set', path: [...located.editPath, field], value: next as never }],
        { ...values, [field]: next },
        values,
        version,
      );
      const result = applyEdits(text, ops, { schemasDir, version });
      const out = [...result.replacements]
        .sort((a, b) => b.range.start - a.range.start)
        .reduce((t, r) => t.slice(0, r.range.start) + r.newText + t.slice(r.range.end), text);
      const what = `${kind}.${field}`;
      dump(`add-${what}`, out);
      if (out === text) problems.push(`${what}: строка не добавляется`);
      const error = zabbixError(out);
      if (error !== null) problems.push(`${what}: ${error.slice(0, 200)}`);
    }
  }
  return problems;
}

describe.each(versions)('эталон %s', (version) => {
  const text = fs.readFileSync(path.join(__dirname, version, 'template.xml'), 'utf8');

  it('чтение, формы, правка, удаление', () => {
    expect([...new Set(check(text, version, 'xml'))]).toEqual([]);
  });

  it('добавление', () => {
    expect(additions(text, version)).toEqual([]);
  });
});

/** Правка, переименование и удаление – по одному объекту каждого вида. */
function changes(text: string, version: string): void {
  const patch = (ops: Parameters<typeof applyEdits>[1]): string =>
    [...applyEdits(text, ops, { schemasDir, version }).replacements]
      .sort((a, b) => b.range.start - a.range.start)
      .reduce((t, r) => t.slice(0, r.range.start) + r.newText + t.slice(r.range.end), text);
  const seen = new Set<string>();
  for (const node of buildModel(text, schemasDir, 'xml').nodes.values()) {
    const kind = formKindForNodeKind(node.kind);
    if (kind === null || node.kind === 'lld' || node.kind.endsWith('root') || seen.has(node.kind)) {
      continue;
    }
    seen.add(node.kind);
    const located = locateNode(text, node.id, version)!;
    const layout = prepareLayout(
      legacyLayout(layoutForKind(kind)!, version),
      text,
      node.id,
      version,
    );
    const values = buildValues(layout, located.value);
    const edit = (field: string, value: unknown, what: string): void => {
      const ops = legacyOps(
        text,
        located,
        [{ kind: 'set', path: [...located.editPath, field], value: value as never }],
        { ...values, [field]: value },
        values,
        version,
      );
      dump(`${what}-${node.kind}`, patch(ops));
    };
    const rows = layout.tabs.flatMap((t) => t.sections.flatMap((s) => s.rows));
    if (rows.some((r) => r.path === 'description')) edit('description', 'edited <&>', 'edit');
    if (rows.some((r) => r.path === 'preprocessing')) {
      const steps = (values['preprocessing'] ?? []) as { type: string }[];
      if (!steps.some((s) => s.type === 'REGEX')) {
        const step = { type: 'REGEX', parameters: ['(.*)', '\\1'] };
        edit('preprocessing', [...steps, step], 'step');
      }
    }
    for (const field of ['applications', 'valuemaps']) {
      const list = values[field] as { name: string }[] | undefined;
      if (kind === 'template' && list?.length) {
        edit(field, [{ ...list[0], name: 'Renamed' }, ...list.slice(1)], `rename-${field}`);
      }
    }
    if (node.kind === 'valuemap' && typeof values['name'] === 'string') {
      edit('name', 'Renamed map', 'rename');
    }
    dump(`delete-${node.kind}`, patch(planDeletion(text, version, { nodeId: node.id }).ops));
  }
}

describe.runIf(process.env['GOLDEN_OUT'])('результаты действий', () => {
  it.each(versions)('%s', (version) => {
    changes(fs.readFileSync(path.join(__dirname, version, 'template.xml'), 'utf8'), version);
  });
});
