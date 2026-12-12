/**
 * Ядро дополнения (контракт E2): ключи, константы, сниппеты, ссылки.
 * Не зависит от vscode API; позиция – смещение UTF-16 в тексте.
 */
import type {
  CompletionContext,
  CompletionItem,
  CompletionResult,
  FieldMetadata,
  LoadFieldMetadata,
  QuickFixId,
  QuickFixResult,
} from '../../../docs/contracts/complete';
import { generateUuid } from '../../../docs/contracts/complete';
import type {
  MultipleCondition,
  Rule,
  RuleFn,
  ValueMapNode,
  ValueNode,
} from '../../../docs/contracts/diagnostics';
import { XML, isRuleFn } from '../../../docs/contracts/diagnostics';

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Проверка `if`-условия MULTIPLE для дополнения.
 * Возвращает true, если условие выполняется для текущих данных.
 */
function ifConditionMatches(
  condition: MultipleCondition,
  data: ValueMapNode,
  siblings: Record<string, Rule>,
): boolean {
  if (isRuleFn(condition)) {
    // Hook-предикат: для дополнения считаем условие выполненным
    // (не можем вызвать хук без движка; лучше показать лишний ключ,
    // чем скрыть валидный).
    return true;
  }
  const fieldName = condition.tag;
  const present = data.entries.get(fieldName);
  if (present !== undefined) {
    const value = present.kind === 'scalar' ? String(present.value) : '';
    return Object.values(condition.in).includes(value);
  }
  // Поле отсутствует: проверяем по default
  const fieldRule = siblings[fieldName];
  if (!fieldRule) return false;
  const resolved = resolveMultiple(fieldRule, data, siblings);
  if (!resolved) return false;
  if (resolved.default === undefined) return false;
  const key = String(resolved.default);
  return hasOwn(condition.in, key);
}

/**
 * Разрешение MULTIPLE-правил до конечного правила.
 * Возвращает null, если ни одна ветка не совпала.
 */
function resolveMultiple(
  rule: Rule,
  data: ValueMapNode,
  siblings: Record<string, Rule>,
): Rule | null {
  let current = rule;
  while (current.type & XML.MULTIPLE) {
    const branches = Array.isArray(current.rules) ? current.rules : null;
    if (!branches) return null;
    let matched: Rule | null = null;
    for (const branch of branches) {
      if (branch.else !== undefined) {
        matched = branch;
        break;
      }
      if (branch.if !== undefined && ifConditionMatches(branch.if, data, siblings)) {
        matched = branch;
        break;
      }
    }
    if (!matched) return null;
    current = {
      ...matched,
      type: (rule.type & XML.REQUIRED) | matched.type,
      ...(matched.default === undefined && rule.default !== undefined
        ? { default: rule.default }
        : {}),
    };
  }
  return current;
}

/**
 * Получение валидных ключей для mapping-контекста.
 * Учитывает `if`-условия MULTIPLE и `check_unexpected`.
 */
function getValidKeys(
  rule: Rule,
  data: ValueMapNode,
  siblings: Record<string, Rule>,
): Map<string, { rule: Rule; required: boolean }> {
  const result = new Map<string, { rule: Rule; required: boolean }>();
  const tagRules = (rule.rules ?? {}) as Record<string, Rule>;

  for (const [tag, rawRule] of Object.entries(tagRules)) {
    const resolved = resolveMultiple(rawRule, data, siblings);
    if (!resolved) continue;
    if (resolved.type & XML.IGNORE_TAG) continue;
    const required = (resolved.type & XML.REQUIRED) !== 0;
    result.set(tag, { rule: resolved, required });
  }
  return result;
}

/**
 * Получение констант для скалярного поля.
 */
function getConstants(rule: Rule): string[] {
  if (!rule.in) return [];
  return Object.values(rule.in);
}

/**
 * Определение позиции в строке: ключ, значение или пустая строка.
 */
function getPositionContext(text: string, position: number): 'key' | 'value' | 'empty' {
  // Ищем начало строки
  let lineStart = 0;
  for (let i = position - 1; i >= 0; i--) {
    if (text[i] === '\n') {
      lineStart = i + 1;
      break;
    }
  }
  const line = text.slice(lineStart, position);
  const trimmed = line.trimStart();

  // Пустая строка или только пробелы
  if (trimmed.length === 0) return 'empty';

  // Если есть двоеточие до позиции – мы в значении
  const colonIdx = line.indexOf(':');
  if (colonIdx !== -1 && colonIdx < position - lineStart) {
    return 'value';
  }

  // Если строка начинается с '-' – это элемент списка
  if (trimmed.startsWith('-')) {
    // Проверяем, есть ли двоеточие после '-'
    const afterDash = trimmed.slice(1).trimStart();
    const colonIdxAfterDash = afterDash.indexOf(':');
    if (colonIdxAfterDash !== -1) {
      return 'value';
    }
    return 'key';
  }

  // Иначе – мы в ключе
  return 'key';
}

/**
 * Поиск ссылок внутри файла (имена шаблонов, ключи элементов и т.д.).
 */
function findInFileReferences(text: string, kind: string): string[] {
  const refs = new Set<string>();
  // Поиск UUID
  if (kind === 'uuid') {
    const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
    const matches = text.match(uuidRe);
    if (matches) {
      for (const m of matches) refs.add(m);
    }
  }
  // Поиск имён шаблонов
  if (kind === 'template') {
    const templateRe = /template:\s*'?([\w.-]+)'?/g;
    let m: RegExpExecArray | null;
    while ((m = templateRe.exec(text)) !== null) {
      refs.add(m[1]);
    }
  }
  // Поиск ключей элементов
  if (kind === 'item_key') {
    const keyRe = /key:\s*'?([\w.\/[\]-]+)'?/g;
    let m: RegExpExecArray | null;
    while ((m = keyRe.exec(text)) !== null) {
      refs.add(m[1]);
    }
  }
  return [...refs];
}

/**
 * Генерация сниппетов для новых объектов.
 */
function generateSnippets(rule: Rule, tag: string, prefix: string): CompletionItem[] {
  const snippets: CompletionItem[] = [];

  // Для ARRAY-правил – сниппет с UUID
  if (rule.type & XML.ARRAY) {
    const innerRules = (rule.rules ?? {}) as Record<string, Rule>;
    const lines: string[] = [];

    // UUID
    if (hasOwn(innerRules, 'uuid')) {
      lines.push(`  uuid: '${generateUuid()}'`);
    }

    // Основные поля
    for (const [key, innerRule] of Object.entries(innerRules)) {
      if (key === 'uuid') continue;
      if (innerRule.default !== undefined) {
        const val =
          typeof innerRule.default === 'number' ? innerRule.default : `'${innerRule.default}'`;
        lines.push(`  ${key}: ${val}`);
      } else if (innerRule.type & XML.ARRAY) {
        lines.push(`  ${key}: []`);
      } else if (innerRule.type & XML.INDEXED_ARRAY) {
        lines.push(`  ${key}: []`);
      } else {
        lines.push(`  ${key}: ''`);
      }
    }

    const insertText = lines.join('\n');
    snippets.push({
      label: `${tag} (new)`,
      detail: 'New object with generated UUID',
      insertText,
      isSnippet: false,
      kind: 'snippet',
      sortPriority: 100,
      range: null,
    });
  }

  return snippets;
}

/**
 * Основной вход ядра дополнения (контракт `CompleteAt`).
 */
export function completeAt(ctx: CompletionContext): CompletionResult {
  const { rule, data, siblings, text, position } = ctx;
  const items: CompletionItem[] = [];
  const posCtx = getPositionContext(text, position);
  const inKey = posCtx === 'key';
  const inValue = posCtx === 'value';

  // Если позиция в значении – предлагаем константы
  if (inValue) {
    // Пытаемся определить текущее поле
    const currentField = getCurrentField(text, position);
    if (currentField && siblings[currentField]) {
      const fieldRule = siblings[currentField];
      const resolved = resolveMultiple(fieldRule, data, siblings);
      if (resolved) {
        const constants = getConstants(resolved);
        for (const c of constants) {
          items.push({
            label: c,
            detail: 'Constant',
            insertText: c,
            isSnippet: false,
            kind: 'constant',
            sortPriority: 50,
            range: null,
          });
        }
      }
    }
    return { items, inKey, inValue };
  }

  // Если позиция в ключе или на пустой строке – предлагаем валидные ключи
  if (inKey || posCtx === 'empty') {
    const validKeys = getValidKeys(rule, data, siblings);
    for (const [tag, info] of validKeys) {
      const isRequired = info.required;
      const detail = isRequired ? 'Required field' : 'Optional field';
      items.push({
        label: tag,
        detail,
        insertText: `${tag}: `,
        isSnippet: false,
        kind: 'key',
        sortPriority: isRequired ? 10 : 20,
        range: null,
      });
    }

    // Сниппеты для новых объектов
    for (const [tag, info] of validKeys) {
      if (info.rule.type & (XML.ARRAY | XML.INDEXED_ARRAY)) {
        const prefix = info.rule.prefix ?? tag;
        const snippets = generateSnippets(info.rule, tag, prefix);
        items.push(...snippets);
      }
    }

    // Ссылки внутри файла
    const refs = findInFileReferences(text, 'uuid');
    for (const ref of refs) {
      items.push({
        label: ref,
        detail: 'UUID in file',
        insertText: ref,
        isSnippet: false,
        kind: 'reference',
        sortPriority: 100,
        range: null,
      });
    }
  }

  return { items, inKey, inValue };
}

/**
 * Определение текущего поля по позиции.
 */
function getCurrentField(text: string, position: number): string | null {
  // Ищем начало строки
  let lineStart = 0;
  for (let i = position - 1; i >= 0; i--) {
    if (text[i] === '\n') {
      lineStart = i + 1;
      break;
    }
  }
  const line = text.slice(lineStart, position);
  const colonIdx = line.indexOf(':');
  if (colonIdx === -1) return null;
  const key = line.slice(0, colonIdx).trim();
  // Убираем кавычки
  return key.replace(/^['"]|['"]$/g, '');
}

/**
 * Загрузка метаданных полей из JSON.
 */
export const loadFieldMetadata: LoadFieldMetadata = (fieldsJson: string) => {
  const parsed = JSON.parse(fieldsJson) as Record<string, FieldMetadata>;
  return new Map(Object.entries(parsed));
};

/**
 * Генерация quick fixes.
 */
export function generateQuickFixes(
  diagnostic: { code: string; message: string; path: string; tag: string | null },
  text: string,
  position: number,
): QuickFixResult[] {
  const fixes: QuickFixResult[] = [];

  // Для missing-tag – добавить ключ
  if (diagnostic.code === 'missing-tag' && diagnostic.tag) {
    // Ищем позицию вставки (конец текущего mapping)
    const insertPos = findMappingEnd(text, position);
    fixes.push({
      id: 'add-missing-key' as QuickFixId,
      label: `Add missing key: ${diagnostic.tag}`,
      insertText: `\n  ${diagnostic.tag}: ''`,
      range: { start: insertPos, end: insertPos },
    });
  }

  // Для unexpected-tag – удалить ключ
  if (diagnostic.code === 'unexpected-tag' && diagnostic.tag) {
    const keyRange = findKeyRange(text, diagnostic.tag, position);
    if (keyRange) {
      fixes.push({
        id: 'remove-unexpected-key' as QuickFixId,
        label: `Remove unexpected key: ${diagnostic.tag}`,
        insertText: '',
        range: keyRange,
      });
    }
  }

  // Для unexpected-constant – исправить значение
  if (diagnostic.code === 'unexpected-constant') {
    // Извлекаем неверное значение из сообщения
    const match = diagnostic.message.match(/unexpected constant "([^"]+)"/);
    if (match) {
      const badValue = match[1];
      const valueRange = findValueRange(text, badValue, position);
      if (valueRange) {
        fixes.push({
          id: 'fix-constant-value' as QuickFixId,
          label: `Fix constant value`,
          insertText: '',
          range: valueRange,
        });
      }
    }
  }

  return fixes;
}

/**
 * Поиск конца mapping'а для вставки нового ключа.
 */
function findMappingEnd(text: string, position: number): number {
  // Упрощённо: возвращаем позицию (в реальном реализации нужно
  // определить конец текущего блока)
  return position;
}

/**
 * Поиск диапазона ключа в тексте.
 */
function findKeyRange(
  text: string,
  key: string,
  nearPosition: number,
): { start: number; end: number } | null {
  // Ищем ключ рядом с позицией
  const searchStart = Math.max(0, nearPosition - 500);
  const searchEnd = Math.min(text.length, nearPosition + 500);
  const searchArea = text.slice(searchStart, searchEnd);
  const keyPattern = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`, 'm');
  const match = keyPattern.exec(searchArea);
  if (!match) return null;
  // Находим конец строки
  const lineEnd = searchArea.indexOf('\n', match.index + match[0].length);
  const end = lineEnd === -1 ? searchEnd : lineEnd;
  return { start: searchStart + match.index, end: searchStart + end };
}

/**
 * Поиск диапазона значения в тексте.
 */
function findValueRange(
  text: string,
  value: string,
  nearPosition: number,
): { start: number; end: number } | null {
  const searchStart = Math.max(0, nearPosition - 500);
  const searchEnd = Math.min(text.length, nearPosition + 500);
  const searchArea = text.slice(searchStart, searchEnd);
  const idx = searchArea.indexOf(value);
  if (idx === -1) return null;
  return { start: searchStart + idx, end: searchStart + idx + value.length };
}
