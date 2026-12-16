/**
 * Контракт P2: XML AST шаблона Zabbix.
 *
 * Разбор повторяет `CXmlImportReader::read()` / `xml_to_array()` (коммит
 * `zabbix.lock`): суффиксы повторных тегов (`item`, `item1`, … – суффикс равен
 * числу ключей родителя на момент вставки), пустой тег (`<a/>`, `<a></a>`) как
 * скаляр `''`, атрибуты как дочерние узлы. Узлы – те же типы, что и в
 * `ast.ts` (document/mapping/entry/scalar); текст документа – единственная
 * модель данных.
 *
 * Отличия от YAML:
 * - скаляр XML – всегда строка (типизации `5`→int / `true`→bool нет);
 * - пробельные текстовые узлы игнорируются, CDATA – нет;
 * - смешанный контент (текст + дочерний тег) и текст при атрибутах – ошибка
 *   (как `throw` в `xml_to_array`);
 * - container style всегда `block`, scalar style всегда `plain`.
 */
import type { AstDocumentNode, AstParseError } from './ast';

export interface XmlParseResult {
  document: AstDocumentNode;
  /**
   * Пусто ⇔ документ принят бы `CXmlImportReader::read()` (well-formed и без
   * ошибок `xml_to_array`). Непусто – дерево частичное.
   */
  errors: AstParseError[];
}

/**
 * Реализация контракта: `src/core/parse/xml.ts`.
 *
 * `parseXml(text: string): XmlParseResult` – единственный вход для
 * последующих задач. Парсер не бросает исключение: ошибки well-formedности и
 * `xml_to_array` копятся в `errors`, дерево достраивается до точки отказа.
 */
export type ParseXml = (text: string) => XmlParseResult;
