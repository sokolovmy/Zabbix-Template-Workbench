/**
 * Контракт E2: дополнение ключей, констант, сниппетов и hover.
 *
 * Ядро (`src/core/complete/`) не зависит от vscode API.
 * Позиция – смещение UTF-16 в тексте (как `AstRange`).
 */
import type { Rule, SourceFormat, ValueMapNode, ValueNode } from './diagnostics';

/** Тип подсказки. */
export type CompletionKind = 'key' | 'constant' | 'snippet' | 'reference';

/** Одна подсказка. */
export interface CompletionItem {
  /** Текст для вставки (ключ, имя константы, сниппет). */
  label: string;
  /** Человекочитаемое описание. */
  detail: string;
  /** Текст, заменяемый при выборе (для сниппетов – шаблон). */
  insertText: string;
  /** true, если `insertText` – сниппет VS Code (с `$1`, `${2:…}` и т.д.). */
  isSnippet: boolean;
  kind: CompletionKind;
  /** Порядок сортировки (меньше – выше). */
  sortPriority: number;
  /** Диапазон для замены (null – вставка в позицию курсора). */
  range: { start: number; end: number } | null;
}

/** Результат дополнения в позиции. */
export interface CompletionResult {
  items: CompletionItem[];
  /** true, если позиция – внутри ключа (до двоеточия). */
  inKey: boolean;
  /** true, если позиция – внутри значения. */
  inValue: boolean;
}

/**
 * Контекст для дополнения: схема, данные в позиции, версия.
 * Передаётся в `completeAt` из extension-слоя.
 */
export interface CompletionContext {
  version: string;
  /** Правило схемы для текущего контекста (mapping). */
  rule: Rule;
  /** Данные текущего mapping (для проверки `if`-условий). */
  data: ValueMapNode;
  /** Сibling-правила (для `if`-условий, которые ссылаются на других соседей). */
  siblings: Record<string, Rule>;
  /** Текст документа (для поиска ссылок внутри файла). */
  text: string;
  /** Позиция курсора (смещение UTF-16). */
  position: number;
  /**
   * Формат источника (X2b): контекст позиции и текст вставки – для YAML
   * (`key: `), XML (пара тегов) и JSON (кавычки и запятые). По умолчанию
   * `yaml`.
   */
  format?: SourceFormat;
}

/**
 * Реализация контракта: `src/core/complete/index.ts`.
 *
 * `completeAt(ctx): CompletionResult` – единственный вход ядра дополнения.
 * Не мутирует вход; возвращает список подсказок.
 */
export type CompleteAt = (ctx: CompletionContext) => CompletionResult;

/** Метаданные поля для hover (из `metadata/fields.json`). */
export interface FieldMetadata {
  /** Описание поля. */
  description: string;
  /** Тип значения (human-readable). */
  valueType: string;
  /** Обязательное поле. */
  required: boolean;
  /** Разрешённые значения (для констант). */
  constants?: string[];
  /** Ссылка на документацию. */
  docUrl?: string;
}

/**
 * Загрузка метаданных полей из `metadata/fields.json`.
 * Ключ – путь к полю (например, `templates.template.uuid`).
 */
export type LoadFieldMetadata = (fieldsJson: string) => Map<string, FieldMetadata>;

/**
 * Идентификатор quick fix.
 */
export type QuickFixId =
  'add-missing-key' | 'remove-unexpected-key' | 'fix-constant-value' | 'add-uuid';

/** Результат quick fix. */
export interface QuickFixResult {
  id: QuickFixId;
  label: string;
  /** Текст для вставки/замены. */
  insertText: string;
  /** Диапазон для замены. */
  range: { start: number; end: number };
}

/**
 * Генерация UUIDv4 (для сниппетов).
 * Использует `crypto.randomUUID()` из Node.js.
 */
export function generateUuid(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { randomUUID } = require('node:crypto') as { randomUUID: () => string };
  return randomUUID();
}
