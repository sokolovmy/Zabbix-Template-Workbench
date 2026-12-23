/**
 * Черновик формы (карточка F2): чистая логика синхронизации с текстом.
 *
 * Черновик помнит ID узла, версию и исходные значения. «Текст – единственная
 * модель данных»: при изменении текста черновик сверяется с документом.
 * Модуль не зависит от vscode API – весь диалог с пользователем («Взять из
 * документа» / «Оставить моё») делает extension по результату `syncDraft`.
 */
import type { FormValue } from '../../../docs/contracts/view';
import { deepEqual } from './locate';

/** Черновик одного узла: исходные и текущие значения по путям формы. */
export interface Draft {
  nodeId: string;
  version: string | null;
  /** Значения в документе на момент создания/последней синхронизации. */
  original: Record<string, FormValue>;
  /** Значения в форме (редактируемые). */
  current: Record<string, FormValue>;
}

export type ConflictChoice = 'document' | 'mine';

export interface SyncResult {
  draft: Draft;
  /** Пути, где документ изменил поле, которое пользователь тоже изменил. */
  conflicts: string[];
  /** true, если черновик отличается от исходных значений (есть несохранённое). */
  dirty: boolean;
}

function clone<T>(v: T): T {
  return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T);
}

export function cloneValues(v: Record<string, FormValue>): Record<string, FormValue> {
  return clone(v);
}

/** Создать черновик: исходные = текущие = значения документа. */
export function createDraft(
  nodeId: string,
  version: string | null,
  docValues: Record<string, FormValue>,
): Draft {
  return {
    nodeId,
    version,
    original: cloneValues(docValues),
    current: cloneValues(docValues),
  };
}

/** true, если пользователь изменил путь (текущее ≠ исходное). */
export function isModified(draft: Draft, path: string): boolean {
  return !deepEqual(draft.original[path], draft.current[path]);
}

/** true, если есть хотя бы одно изменённое поле. */
export function isDirty(draft: Draft): boolean {
  const paths = new Set<string>([...Object.keys(draft.original), ...Object.keys(draft.current)]);
  for (const p of paths) {
    if (isModified(draft, p)) return true;
  }
  return false;
}

/**
 * Синхронизировать черновик с документом после изменения текста.
 *
 * - Поле, которое пользователь НЕ менял, – синхронизируется с документом
 *   (original и current принимают значение документа).
 * - Поле, которое пользователь менял, а документ не менял, – остаётся
 *   (правка пользователя сохраняется).
 * - Поле, которое изменили и пользователь, и документ, – конфликт; в
 *   `conflicts` его путь, значения не меняются до выбора пользователя.
 *
 * Вход не мутируется; возвращает новый черновик.
 */
export function syncDraft(draft: Draft, docValues: Record<string, FormValue>): SyncResult {
  const original = cloneValues(draft.original);
  const current = cloneValues(draft.current);
  const conflicts: string[] = [];

  const paths = new Set<string>([
    ...Object.keys(original),
    ...Object.keys(current),
    ...Object.keys(docValues),
  ]);
  for (const p of paths) {
    // Пустая строка и отсутствие поля – одно и то же (поле трогали, но не заполнили).
    const same = (a?: FormValue, b?: FormValue): boolean => deepEqual(a ?? '', b ?? '');
    // Документ уже совпадает с формой – спорить не о чем.
    const modified = !same(original[p], current[p]) && !same(current[p], docValues[p]);
    const docChanged = !same(original[p], docValues[p]);
    if (modified) {
      if (docChanged) {
        conflicts.push(p);
        continue;
      }
      continue;
    }
    // Пользователь не менял – берём значение документа.
    original[p] = docValues[p];
    current[p] = docValues[p];
  }

  const next: Draft = { nodeId: draft.nodeId, version: draft.version, original, current };
  return { draft: next, conflicts, dirty: isDirty(next) };
}

/**
 * Разрешить конфликты по выбору пользователя.
 * - `document` («Взять из документа»): для конфликтующих путей original и
 *   current принимают значение документа (правка пользователя отбрасывается).
 * - `mine` («Оставить моё»): current остаётся (правка пользователя), original
 *   не меняется – при «Применить» значение пользователя перезапишет документ.
 */
export function resolveConflicts(
  draft: Draft,
  conflicts: string[],
  docValues: Record<string, FormValue>,
  choice: ConflictChoice,
): Draft {
  if (choice === 'mine') {
    // Значение документа учтено: о том же изменении больше не спрашиваем.
    const seen = cloneValues(draft.original);
    for (const p of conflicts) seen[p] = docValues[p];
    return { ...draft, original: seen, current: cloneValues(draft.current) };
  }
  const original = cloneValues(draft.original);
  const current = cloneValues(draft.current);
  for (const p of conflicts) {
    original[p] = docValues[p];
    current[p] = docValues[p];
  }
  return { nodeId: draft.nodeId, version: draft.version, original, current };
}

/**
 * Установить значение поля в форме (сообщение `edit` webview). Возвращает
 * новый черновик; вход не мутируется.
 */
export function setFieldValue(draft: Draft, path: string, value: FormValue): Draft {
  const current = cloneValues(draft.current);
  current[path] = value;
  return { ...draft, current };
}

/**
 * «Отменить»: вернуть значения из документа (current = original) и сбросить
 * черновик. Возвращает null (черновик больше не нужен).
 */
export function revertDraft(draft: Draft): null {
  void draft;
  return null;
}

/**
 * «Применить»: черновик сохранён в документе – сбрасывается. Возвращает null.
 */
export function clearDraft(draft: Draft): null {
  void draft;
  return null;
}
