/**
 * Контракт: подсветка вложенного кода в полях шаблона (semantic tokens).
 *
 * Поля с вложенным кодом: JavaScript – `params` при `type: SCRIPT`/`BROWSER`
 * и `parameters` шагов препроцессинга `type: JAVASCRIPT`; JSON – `posts` при
 * `post_type: JSON`; выражения – `expression`/`recovery_expression` (новый
 * синтаксис ≥5.4, старый ≤5.2 – выбор по версии файла); формулы – `params`
 * при `type: CALCULATED`. Позиции токенов – смещения UTF-16 документа
 * (как `AstRange`/`LangRange`): парсеры `core/lang` и лексеры работают со
 * значением поля, а карта экранирования (`buildValueOffsets`) переводит
 * смещения значения в смещения текста (кавычки YAML, сущности XML, строки
 * JSON – по формату источника; пока реализован YAML, XML/JSON – задача P2/P3).
 *
 * Модуль не зависит от vscode API; слой расширения только кодирует токены
 * в delta-формат `SemanticTokens` и регистрирует provider.
 */
import type { AstScalarNode } from './ast';
import type { SourceFormat } from './diagnostics';

/** Типы токенов подсветки (стандартные типы LSP/VS Code semantic tokens). */
export type HighlightTokenType =
  | 'string'
  | 'number'
  | 'keyword'
  | 'operator'
  | 'comment'
  | 'function'
  | 'variable'
  | 'property'
  | 'macro'
  | 'regexp';

/** Токен подсветки: диапазон в тексте документа, `end` исключительный. */
export interface HighlightToken {
  start: number;
  end: number;
  type: HighlightTokenType;
}

/**
 * Карта экранирования: документальный offset каждого символа значения
 * YAML-скаляра. Длина = `value.length + 1`; последний элемент – позиция
 * сразу за последним символом. Null, если значение не воспроизводится из
 * диапазона `valueRange` (потребитель пропускает поле – лучше без
 * подсветки, чем с неверными позициями).
 */
export type ValueOffsets = number[];

/**
 * Реализация: `src/core/highlight/valueMap.ts`.
 *
 * `buildValueOffsets(text, node, format)` – пересканирует диапазон `valueRange`
 * документа: для YAML plain/quoted сворачивает строки (как Parser.php: обрезка
 * строк-продолжений, пустые строки → '\n', остальные → ' '), для quoted
 * снимает экранирование (`''`, `\x`/`\u`/`\U`/`\n`…); для literal/folded
 * восстанавливает значение из строк блока с отступом; для XML раскрывает
 * сущности (`&amp;`, `&#dd;`, `&#xhh;`); для JSON снимает экранирование строк
 * (`\n`, `\"`, `\uXXXX`…). Если результат не совпадает со значением узла –
 * null.
 */
export type BuildValueOffsets = (
  text: string,
  node: AstScalarNode,
  format?: SourceFormat,
) => ValueOffsets | null;

/**
 * Реализация: `src/core/highlight/index.ts`.
 *
 * `collectSemanticTokens(text, version, format)` – обход AST (`parseDocument`),
 * поиск полей с вложенным кодом, разбор парсерами `core/lang`/лексерми JS/JSON
 * и перевод позиций через карту экранирования. Токены отсортированы по
 * `start` и не пересекаются; ошибки разбора языка не скрывают токены
 * (восстановление парсеров `core/lang` – инкрементальное).
 */
export type CollectSemanticTokens = (
  text: string,
  version: string,
  format?: SourceFormat,
) => HighlightToken[];
