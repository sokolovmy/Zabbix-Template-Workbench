/** Проверки одного шаблона: всё, что делает пользователь. */
import path from 'node:path';
import { planDeletion } from '../../src/core/delete';
import { parseDocument } from '../../src/core/document';
import { applyEdits } from '../../src/core/edit';
import { legacyLayout, legacyOps, locateNode } from '../../src/core/form/legacy';
import { formKindForNodeKind, layoutForKind } from '../../src/core/form/layouts';
import { prepareLayout } from '../../src/core/form/prepare';
import { buildValues } from '../../src/core/form/locate';
import { collectSemanticTokens } from '../../src/core/highlight';
import { buildModel } from '../../src/core/model/model';
import { validateDocumentCore } from '../../src/extension/diagnostics';
import { renderFormHtml } from '../../src/webview/form/render';

const schemasDir = path.resolve(__dirname, '../../schemas');
/** Объектов одного вида на шаблон: формы одинаковы, а корпус большой. */
const PER_KIND = 3;
/** Поля, которые редактируются не в форме объекта, а отдельными узлами дерева. */
const NOT_IN_FORM = new Set([
  'uuid',
  'items',
  'triggers',
  'discovery_rules',
  'item_prototypes',
  'trigger_prototypes',
  'graph_prototypes',
  'host_prototypes',
  'discovery_prototypes',
  'httptests',
  'dashboards',
  'screens',
]);

const patch = (text: string, result: ReturnType<typeof applyEdits>): string =>
  [...result.replacements]
    .sort((a, b) => b.range.start - a.range.start)
    .reduce((t, r) => t.slice(0, r.range.start) + r.newText + t.slice(r.range.end), text);

/** Ошибки без позиций: после правки не должно появиться новых. */
const errors = (text: string, format: 'xml' | 'yaml'): Set<string> =>
  new Set(
    validateDocumentCore(text, schemasDir, format)
      .diagnostics.filter((d) => d.severity === 'error')
      .map((d) => d.message),
  );

export function check(
  text: string,
  version: string,
  format: 'xml' | 'yaml',
  /** Правки и удаление заметно дороже чтения и форм. */
  edits = true,
): string[] {
  const problems: string[] = [];
  const fail = (what: string): void => void problems.push(what);
  const parsed = parseDocument(text);
  if (parsed.errors.length > 0 || parsed.version !== version) return ['файл не разбирается'];

  const before = errors(text, format);
  before.forEach((e) => fail(`диагностика официального шаблона: ${e}`));
  collectSemanticTokens(text, version, format);

  const added = (next: string, what: string): void => {
    for (const e of errors(next, format)) if (!before.has(e)) fail(`${what}: ${e}`);
  };

  const seen = new Map<string, number>();
  for (const node of buildModel(text, schemasDir, format).nodes.values()) {
    const kind = formKindForNodeKind(node.kind);
    const count = seen.get(node.kind) ?? 0;
    // `lld` – раздел дерева, а не объект.
    if (kind === null || node.kind === 'lld' || node.kind.endsWith('root') || count >= PER_KIND)
      continue;
    seen.set(node.kind, count + 1);

    const located = locateNode(text, node.id, version);
    if (!located) {
      fail(`${node.kind}: узел дерева не находится`);
      continue;
    }
    const layout = prepareLayout(
      legacyLayout(layoutForKind(kind)!, version),
      text,
      node.id,
      version,
    );
    const values = buildValues(layout, located.value);
    renderFormHtml(layout, values, { version });

    const rows = layout.tabs.flatMap((t) => t.sections.flatMap((s) => s.rows));
    const atLeast = (since: string): boolean => Number(version) >= Number(since);
    const shown = rows.filter((r) => r.since === undefined || atLeast(r.since));
    const known = new Set(shown.map((r) => r.path?.split('.')[0]));
    for (const key of Object.keys((located.value ?? {}) as object)) {
      // XML: `params` 5.0 форма показывает как `parameters`, списки – по имени поля.
      if (!known.has(key) && !NOT_IN_FORM.has(key)) fail(`${kind}: поле «${key}» не видно в форме`);
    }
    for (const row of shown) {
      const value = row.path ? values[row.path] : undefined;
      if (row.path && row.options && typeof value === 'string' && value !== '') {
        // Поле бывает у нескольких строк (authtype HTTP и SSH): подходит вариант любой.
        const options = shown.filter((r) => r.path === row.path).flatMap((r) => r.options ?? []);
        if (!options.some((o) => o.value === value)) {
          fail(`${kind}.${row.path}: нет варианта «${value}»`);
        }
      }
    }

    if (count > 0 || !edits) continue;
    // Правка описания и добавление шага – по одному разу на вид.
    const edit = (field: string, value: unknown, what: string): void => {
      const ops = legacyOps(
        text,
        located,
        [{ kind: 'set', path: [...located.editPath, field], value: value as never }],
        { ...values, [field]: value },
        values,
        version,
      );
      const result = applyEdits(text, ops, { schemasDir, version });
      if (result.skipped.length > 0) fail(`${kind}: ${what} не записывается`);
      else added(patch(text, result), `${kind}: ${what}`);
    };
    if (known.has('description')) edit('description', 'compat <&> "test"', 'правка описания');
    if (rows.some((r) => r.path === 'preprocessing')) {
      const steps = (values['preprocessing'] ?? []) as unknown[];
      edit(
        'preprocessing',
        [...steps, { type: 'REGEX', parameters: ['(.*)', '\\1'] }],
        'добавление шага',
      );
    }

    const plan = planDeletion(text, version, { nodeId: node.id });
    if (plan.notFound) fail(`${node.kind}: удаление не находит объект`);
    else {
      const result = applyEdits(text, plan.ops, { schemasDir, version });
      const next = patch(text, result);
      if (result.skipped.length > 0 || next === text)
        fail(`${node.kind}: удаление ничего не удаляет`);
      added(next, `${node.kind}: после удаления`);
    }
  }
  return problems;
}
