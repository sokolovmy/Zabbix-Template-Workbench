/**
 * Контракт P3: JSON AST шаблона Zabbix.
 *
 * Разбор повторяет `CJsonImportReader::read()` (коммит `zabbix.lock`):
 * `json_decode($string, true)` – строгий JSON без комментариев и запятых после
 * последнего элемента. Узлы – те же типы, что и в `ast.ts` (document/
 * mapping/entry/sequence/scalar); текст документа – единственная модель
 * данных, дерево и форма – его представления.
 *
 * Правила, специфичные для PHP-читалки (ошибки там, где их даёт Zabbix):
 * - документ-`null` отклоняется: `json_decode` возвращает null, и читалка
 *   бросает исключение (в т.ч. для валидного JSON `null`);
 * - вложенность контейнеров не глубже 511 («Maximum stack depth exceeded»);
 * - одиночный суррогат в `\u`-escape – ошибка («Single unpaired UTF-16
 *   surrogate in unicode escape»);
 * - сырые управляющие символы (< 0x20) внутри строк – ошибка;
 * - дубликаты ключей – НЕ ошибка: значение последнего, позиция первого
 *   (нормализует `valueFromAst`, как в PHP-ассоциативном массиве);
 * - порядок ключей – порядок исходного текста (PHP его сохраняет).
 *
 * Отличия от YAML:
 * - строки – style `double`, `valueRange` – контент внутри кавычек;
 *   числа, boolean и null – style `plain`, `valueRange` = `range`;
 * - контейнеры (object/array) – style `flow`;
 * - ключи всегда строки (style `double`), implicit-скаляры появляются только
 *   при разборе битого текста (пропуск значения у property).
 */
import type { AstDocumentNode, AstParseError } from './ast';

export interface JsonParseResult {
  document: AstDocumentNode;
  /**
   * Пусто ⇔ документ принят бы `CJsonImportReader::read()` (валидный JSON и
   * не `null` на верхнем уровне). Непусто – дерево частичное.
   */
  errors: AstParseError[];
}

/**
 * Реализация контракта: `src/core/parse/json.ts`.
 *
 * `parseJson(text: string): JsonParseResult` – единственный вход для
 * последующих задач. Парсер не бросает исключение: ошибки jsonc-parser
 * (строгий режим: без комментариев и trailing comma) и правила PHP-читалки
 * копятся в `errors`, дерево достраивается до точки отказа.
 */
export type ParseJson = (text: string) => JsonParseResult;
