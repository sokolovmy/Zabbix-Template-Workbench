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
import { fieldOps, formOps } from '../../src/core/form/ops';
import { missingReferences } from '../../src/core/semantic';
import { planRenameUpdates } from '../../src/core/rename/apply';
import { validateDocumentCore } from '../../src/extension/diagnostics';
import { locateObjects } from '../../src/core/form/locate';
import { inShard } from '../shard';
import { xmlToYaml } from './yaml';
import { applyEdits } from '../../src/core/edit';
import { legacyLayout, locateNode } from '../../src/core/form/legacy';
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
  const file = path.join(
    os.tmpdir(),
    `golden-${process.pid}.${text.startsWith('<') ? 'xml' : 'yaml'}`,
  );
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
function dump(label: string, what: string, text: string): void {
  const dir = process.env['GOLDEN_OUT'];
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const format = text.startsWith('<') ? 'xml' : 'yaml';
  const id = String(++dumped).padStart(3, '0');
  const name = `${label}-${id}-${what.replace(/[^\w.-]+/g, '_')}.${format}`;
  fs.writeFileSync(path.join(dir, name), text);
}

type Format = 'xml' | 'yaml';
interface Target {
  id: string;
  kind: string;
  located: NonNullable<ReturnType<typeof locateNode>>;
  layout: ReturnType<typeof prepareLayout>;
  values: ReturnType<typeof buildValues>;
}

/** Все объекты файла, у которых есть форма. */
function targets(text: string, version: string, format: Format): Target[] {
  const out: Target[] = [];
  for (const node of buildModel(text, schemasDir, format).nodes.values()) {
    const kind = formKindForNodeKind(node.kind);
    if (kind === null || node.kind === 'lld' || node.kind.endsWith('root')) continue;
    const located = locateNode(text, node.id, version)!;
    const layout = prepareLayout(
      legacyLayout(layoutForKind(kind)!, version),
      text,
      node.id,
      version,
    );
    const values = buildValues(layout, located.value);
    out.push({ id: node.id, kind: node.kind, located, layout, values });
  }
  return out;
}

/** То же, что делает расширение: правки полей и обновление ссылок. */
function save(text: string, target: Target, next: Target['values'], version: string): string {
  const { located, values } = target;
  const ops = formOps(text, located, next, values, version);
  const result = applyEdits(text, ops, { schemasDir, version });
  const plan = planRenameUpdates(
    text,
    located,
    fieldOps(located, next, values),
    result.replacements,
  );
  return [...result.replacements, ...plan.updates]
    .sort((a, b) => b.range.start - a.range.start)
    .reduce((t, r) => t.slice(0, r.range.start) + r.newText + t.slice(r.range.end), text);
}

/** Новая строка таблицы с допустимыми значениями: Zabbix должен её принять. */
function newRow(
  field: string,
  last: Record<string, unknown>,
  version: string,
): Record<string, unknown> {
  const full = '{Golden template:golden.key[0_0].last()}=3';
  const references: Record<string, Record<string, unknown>> = {
    // Существующие объекты эталона, ещё не упомянутые в таблице.
    'dependencies': {
      name: 'Golden extra',
      expression: Number(version) >= 5.4 ? 'last(/Golden template/golden.key[0_0])=3' : full,
    },
    'templates': { name: 'Golden extra' },
    'group_links': { group: { name: 'Templates/Extra' } },
    'group_prototypes': { name: '{#GOLDEN}_added' },
    'query.columns': { column: 'ServiceName' },
    'query.aggregated_columns': { function: 'COUNT', alias: 'added' },
    'mappings': { value: '99', newvalue: 'added' },
  };
  if (references[field]) return references[field];
  if (field === 'groups') return { name: 'Templates/Added' };
  // Шагов Prometheus и SNMP может быть только по одному – добавляем повторяемый.
  if (field === 'preprocessing') return { type: 'REGEX', parameters: ['(.*)', '\\1'] };
  const copy = structuredClone(last);
  delete copy['uuid']; // у новой строки формы нет чужого uuid
  for (const key of ['name', 'tag', 'macro', 'key']) {
    if (typeof copy?.[key] === 'string') copy[key] = key === 'macro' ? '{$ADDED}' : 'added';
  }
  return copy;
}

/** Добавление строки – в каждую таблицу, какая встречается хотя бы у одного объекта вида. */
function additions(text: string, version: string, format: Format): string[] {
  const problems: string[] = [];
  const done = new Set<string>();
  for (const target of targets(text, version, format)) {
    const rows = target.layout.tabs.flatMap((t) => t.sections.flatMap((s) => s.rows));
    for (const [field, list] of Object.entries(target.values)) {
      const what = `${target.kind}.${field}`;
      if (done.has(what) || !Array.isArray(list) || list.length === 0) continue;
      if (!rows.some((r) => r.path === field)) continue;
      done.add(what);
      const row = newRow(field, list.at(-1) as Record<string, unknown>, version);
      const next = { ...target.values, [field]: [...list, row] as never };
      const out = save(text, target, next, version);
      dump(`${version}-${format}`, `add-${what}`, out);
      if (out === text) problems.push(`${what}: строка не добавляется`);
      const error = zabbixError(out);
      if (error !== null) problems.push(`${what}: ${error.slice(0, 200)}`);
    }
  }
  return problems;
}

/**
 * Правка и удаление – по объекту каждого вида и типа, переименование – по виду.
 * После переименования старого ключа или имени в файле остаться не должно.
 */
function changes(text: string, version: string, format: Format): string[] {
  const problems: string[] = [];
  const done = new Set<string>();
  const once = (what: string): boolean => !done.has(what) && done.add(what).size > 0;
  const label = `${version}-${format}`;
  const errors = new Set(
    validateDocumentCore(text, schemasDir, format).diagnostics.map((d) => d.message),
  );
  const dangling = (t: string): string[] => missingReferences(t, version).map((d) => d.message);
  const before = new Set(dangling(text));
  const verify = (what: string, out: string): void => {
    dump(label, what, out);
    for (const m of dangling(out)) {
      if (!before.has(m)) problems.push(`${what}: висячая ссылка – ${m}`);
    }
    if (out === text) problems.push(`${what}: файл не изменился`);
    for (const d of validateDocumentCore(out, schemasDir, format).diagnostics) {
      if (d.severity === 'error' && !errors.has(d.message)) problems.push(`${what}: ${d.message}`);
    }
  };
  for (const target of targets(text, version, format)) {
    const { kind, values, layout } = target;
    const type = `${kind}-${String(values['type'] ?? '')}`;
    const rows = layout.tabs.flatMap((t) => t.sections.flatMap((s) => s.rows));
    const has = (path: string): boolean => rows.some((r) => r.path === path);
    if (has('description') && once(`edit ${type}`)) {
      verify(`edit-${type}`, save(text, target, { ...values, description: 'edited <&>' }, version));
    }
    for (const field of ['name', 'key', 'template'] as const) {
      const old = values[field];
      // Прототипам и LLD-объектам в имени нужен макрос.
      if (typeof old !== 'string' || !has(field) || !once(`rename ${kind}.${field}`)) continue;
      const macro = old.includes('{#') ? '{#GOLDEN}' : '';
      const renamed = field === 'key' ? `renamed.key[${macro}]` : `Renamed ${field}${macro}`;
      const out = save(text, target, { ...values, [field]: renamed }, version);
      verify(`rename-${kind}.${field}`, out);
      const unique = field === 'key' || (kind === 'template' && field === 'template');
      // У шаблона ищем именно ссылки: то же имя есть у триггера и в видимом имени.
      const references =
        field === 'template'
          ? [`/${old}/`, `{${old}:`, `<host>${old}</host>`, `host: "${old}"`]
          : [old];
      if (unique && references.some((r) => out.includes(r))) {
        problems.push(`${kind}.${field}: остались ссылки на «${old}»`);
      }
    }
    for (const field of ['applications', 'valuemaps']) {
      const list = values[field] as { name: string }[] | undefined;
      if (list?.length && once(`rename ${kind}.${field}`)) {
        const next = [{ ...list[0]!, name: 'Renamed' }, ...list.slice(1)] as never;
        verify(
          `rename-${kind}.${field}`,
          save(text, target, { ...values, [field]: next }, version),
        );
      }
    }
    if (once(`delete ${type}`)) {
      const plan = planDeletion(text, version, { nodeId: target.id });
      const result = applyEdits(text, plan.ops, { schemasDir, version });
      const out = [...result.replacements]
        .sort((a, b) => b.range.start - a.range.start)
        .reduce((t, r) => t.slice(0, r.range.start) + r.newText + t.slice(r.range.end), text);
      verify(`delete-${type}`, out);
    }
  }
  return problems;
}

/** XML – сам эталон, YAML (с 5.2) получается из него. */
const cases = versions
  .flatMap((version) => {
    const formats: Format[] = Number(version) >= 5.2 ? ['xml', 'yaml'] : ['xml'];
    return formats.map((format) => ({ version, format }));
  })
  .filter((_, i) => inShard(i));

describe.each(cases)('эталон $version $format', ({ version, format }) => {
  const xml = fs.readFileSync(path.join(__dirname, version, 'template.xml'), 'utf8');
  const text = format === 'xml' ? xml : xmlToYaml(xml);

  it('чтение и формы', () => {
    dump(`${version}-${format}`, 'original', text);
    expect([...new Set(check(text, version, format))]).toEqual([]);
  });

  it('добавление', () => {
    expect(additions(text, version, format)).toEqual([]);
  });

  it('правка, переименование, удаление', () => {
    expect(changes(text, version, format)).toEqual([]);
  });
});

describe.each(versions.filter((_, i) => inShard(i)))('эталон %s: каскад', (version) => {
  it('удаление мастер-элемента проходит целиком', () => {
    const full = fs.readFileSync(path.join(__dirname, version, 'template.xml'), 'utf8');
    // От мастера должны зависеть все правила: тогда снимается весь список вместе с вложенным.
    const others = locateObjects(full).filter(
      (o) => o.kind === 'lld' && (o.value as Record<string, unknown>)['type'] !== 'DEPENDENT',
    );
    const reduced = applyEdits(
      full,
      others.map((o) => ({ kind: 'remove' as const, path: o.editPath })),
      { schemasDir, version },
    );
    const text = [...reduced.replacements]
      .sort((a, b) => b.range.start - a.range.start)
      .reduce((t, r) => t.slice(0, r.range.start) + r.newText + t.slice(r.range.end), full);
    const master = locateObjects(text).find(
      (o) => o.kind === 'item' && (o.value as Record<string, unknown>)['key'] === 'golden.key[0_0]',
    )!;
    const plan = planDeletion(text, version, { nodeId: master.nodeId });
    const result = applyEdits(text, plan.ops, { schemasDir, version });
    expect(result.skipped).toEqual([]);
  });
});
