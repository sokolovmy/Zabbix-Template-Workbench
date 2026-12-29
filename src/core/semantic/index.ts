/**
 * S2: публичный API семантического прохода – индекс ссылок и проверки
 * (UUID + разрешение ссылок). Контракт – `docs/contracts/refs.ts`. Вход –
 * текст шаблона; S2 сам выполняет `parseYaml` (P1) + `valueFromAst` (V1).
 * Текст нужен для точных позиций ссылок в многострочных block-скалярах.
 * Модуль не зависит от vscode API и не мутирует вход.
 */
import type {
  AnalyzeSemantics,
  BuildReferenceIndex,
  ReferenceIndex,
  SemanticResult,
} from '../../../docs/contracts/refs';
import type { Diagnostic } from '../../../docs/contracts/diagnostics';
import { parseDocument } from '../document';
import { valueFromAst } from '../rules/ast';
import { collect } from './collect';
import { xmlLists } from './xmlLists';
import { checkUuids, validateUuidFormat } from './uuid';
import { resolveReferences } from './resolve';
import { asMap, fieldList, fieldNode, fieldString } from './node';

const valuesOf = (text: string, document: Parameters<typeof valueFromAst>[0]) => {
  const values = valueFromAst(document);
  return text.trimStart().startsWith('<') ? xmlLists(values) : values;
};

/** Собрать индекс объектов и ссылок файла (позиции – UTF-16). */
export const buildReferenceIndex: BuildReferenceIndex = (
  text: string,
  version: string,
): ReferenceIndex => {
  const { document } = parseDocument(text);
  const { objects, references } = collect(valuesOf(text, document), version, text);
  return { objects, references };
};

/**
 * Индекс + семантические диагностики: формат и уникальность UUID – ошибки
 * (`uuid-format`/`uuid-duplicate`), неразрешённые в файле ссылки –
 * предупреждения (`reference-unresolved`).
 */
export const analyzeSemantics: AnalyzeSemantics = (
  text: string,
  version: string,
): SemanticResult => {
  const { document } = parseDocument(text);
  const { objects, references, uuids } = collect(valuesOf(text, document), version, text);
  const diagnostics = [...checkUuids(uuids), ...resolveReferences(references, objects)];
  return { index: { objects, references }, diagnostics };
};

/**
 * Предупреждения для панели Problems: зависимости триггеров и value maps,
 * которых нет в файле. Группы и шаблоны могут уже быть на сервере – их не трогаем.
 */
export function missingReferences(text: string, version: string): Diagnostic[] {
  const { document } = parseDocument(text);
  const values = valuesOf(text, document);
  const { objects, references } = collect(values, version, text);
  // ≤5.2: value maps общие для файла (`zabbix_export.value_maps`).
  const root = asMap(values);
  const exp = root === null ? null : asMap(fieldNode(root, 'zabbix_export'));
  const shared = new Set(
    (exp === null ? [] : fieldList(exp, 'value_maps')).map((node) => {
      const map = asMap(node);
      return map === null ? null : fieldString(map, 'name');
    }),
  );
  const checked = references.filter(
    (ref) =>
      ref.kind === 'trigger_dependency' ||
      (ref.kind === 'valuemap' && !(ref.target.kind === 'valuemap' && shared.has(ref.target.name))),
  );
  return resolveReferences(checked, objects);
}

export { collect } from './collect';
export { checkUuids, validateUuidFormat } from './uuid';
export { resolveReferences } from './resolve';
export { extractExpressionRefs } from './expressions';
export type { CollectResult } from './collect';
export type { UuidFormatResult } from './uuid';
export type { ExpressionRefOptions } from './expressions';
