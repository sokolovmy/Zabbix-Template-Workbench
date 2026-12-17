/**
 * Контракт X2a: слой «формат документа».
 *
 * Единая точка входа расширения для разбора шаблонов трёх форматов (YAML,
 * XML, JSON): формат определяется по языку документа и содержимому
 * (`<zabbix_export>` в XML, ключ `zabbix_export` в JSON), версия – по
 * формату. Прямой вызов парсеров вне ядра запрещён тестом на grep.
 */
import type { AstDocumentNode, AstParseError } from '../../docs/contracts/ast';
import { parseYaml } from './parse/yaml';
import { parseXml } from './parse/xml';
import { parseJson } from './parse/json';
import { detectVersion } from './versions';

export type DocFormat = 'yaml' | 'xml' | 'json';

export interface DocumentInfo {
  format: DocFormat;
  document: AstDocumentNode;
  /** Ошибки парсера; пусто ⇔ документ принят бы эталонным reader'ом формата. */
  errors: AstParseError[];
  /** Версия Zabbix из файла (null – не zabbix_export или нет версии). */
  version: string | null;
}

/** Общий селектор документов (X2a): yaml/xml/json, схемы file и untitled. */
export const DOCUMENT_SELECTOR: ReadonlyArray<{ language: string; scheme: string }> = [
  { language: 'yaml', scheme: 'file' },
  { language: 'xml', scheme: 'file' },
  { language: 'json', scheme: 'file' },
  { language: 'yaml', scheme: 'untitled' },
  { language: 'xml', scheme: 'untitled' },
  { language: 'json', scheme: 'untitled' },
];

/** Формат по языку и содержимому; неизвестный язык – по маркерам, иначе yaml. */
export function detectFormat(text: string, languageId?: string): DocFormat {
  if (/<zabbix_export[\s>]/.test(text)) return 'xml';
  if (languageId === 'xml') return 'xml';
  if (languageId === 'json' || /^\s*\{/.test(text)) return 'json';
  return 'yaml';
}

/** Язык документа → формат (undefined – детект по содержимому). */
export function formatForLanguage(languageId?: string): DocFormat | undefined {
  return languageId === 'yaml' || languageId === 'xml' || languageId === 'json'
    ? languageId
    : undefined;
}

/** true ⇔ текст содержит zabbix_export в любом из трёх форматов. */
export function isZabbixDocument(text: string): boolean {
  return (
    /^zabbix_export:/m.test(text) ||
    /<zabbix_export[\s>]/.test(text) ||
    /"zabbix_export"\s*:/.test(text)
  );
}

/** Версия внутри блока zabbix_export; обход ограничен закрытием блока. */
function detectVersionIn(text: string, format: DocFormat): string | null {
  if (format === 'yaml') return detectVersion(text);
  const open = format === 'xml' ? '<zabbix_export' : '"zabbix_export"';
  const close = format === 'xml' ? '</zabbix_export>' : null;
  const start = text.indexOf(open);
  if (start < 0) return null;
  const end = close ? text.indexOf(close, start) : text.length;
  const block = text.slice(start, end < 0 ? text.length : end);
  const re =
    format === 'xml' ? /<version>\s*(\d+\.\d+)\s*<\/version>/ : /"version"\s*:\s*"(\d+\.\d+)"/;
  const m = re.exec(block);
  return m ? m[1] : null;
}

export function parseDocument(text: string, languageId?: string): DocumentInfo {
  const format = detectFormat(text, languageId);
  const result =
    format === 'xml' ? parseXml(text) : format === 'json' ? parseJson(text) : parseYaml(text);
  return {
    format,
    document: result.document,
    errors: result.errors,
    version: detectVersionIn(text, format),
  };
}
