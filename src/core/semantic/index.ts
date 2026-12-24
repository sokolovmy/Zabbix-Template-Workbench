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
import { parseDocument } from '../document';
import { valueFromAst } from '../rules/ast';
import { collect } from './collect';
import { xmlLists } from './xmlLists';
import { checkUuids, validateUuidFormat } from './uuid';
import { resolveReferences } from './resolve';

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

export { collect } from './collect';
export { checkUuids, validateUuidFormat } from './uuid';
export { resolveReferences } from './resolve';
export { extractExpressionRefs } from './expressions';
export type { CollectResult } from './collect';
export type { UuidFormatResult } from './uuid';
export type { ExpressionRefOptions } from './expressions';
