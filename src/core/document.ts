/**
 * Контракт X2a: слой «формат документа».
 *
 * Единая точка входа расширения для разбора шаблонов трёх форматов (YAML,
 * XML, JSON): формат определяется по языку документа и содержимому
 * (`<zabbix_export>` в XML, ключ `zabbix_export` в JSON), версия – по
 * формату. Прямой вызов парсеров вне ядра запрещён тестом на grep.
 */
import type { AstDocumentNode, AstParseError } from '../contracts/ast';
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

/**
 * Версия из AST: значение ключа `version` под `zabbix_export`. Берётся исходный
 * текст скаляра, а не разобранное значение: иначе `8.0` превращается в `8`.
 */
function versionFromAst(document: AstDocumentNode, text: string): string | null {
  const root = document.root;
  if (root.kind !== 'mapping') return null;
  const exportEntry = root.entries.find((e) => String(e.key.value) === 'zabbix_export');
  if (!exportEntry || exportEntry.value.kind !== 'mapping') return null;
  const versionEntry = exportEntry.value.entries.find((e) => String(e.key.value) === 'version');
  if (!versionEntry || versionEntry.value.kind !== 'scalar' || versionEntry.value.implicit) {
    return null;
  }
  const { start, end } = versionEntry.value.range;
  const raw = text
    .slice(start, end)
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2');
  return /^\d+\.\d+$/.test(raw) ? raw : null;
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

/**
 * Один и тот же текст за одно действие разбирают модель, диагностика, поиск
 * объектов и правки – последние разборы запоминаются. Результат только читают.
 */
const CACHE_SIZE = 4;
const cache: { text: string; format: DocFormat; info: DocumentInfo }[] = [];

export function parseDocument(text: string, languageId?: string): DocumentInfo {
  const format = detectFormat(text, languageId);
  const hit = cache.findIndex((e) => e.format === format && e.text === text);
  const [entry] = hit < 0 ? [{ text, format, info: parse(text, format) }] : cache.splice(hit, 1);
  cache.unshift(entry!);
  cache.length = Math.min(cache.length, CACHE_SIZE);
  return entry!.info;
}

function parse(text: string, format: DocFormat): DocumentInfo {
  const result =
    format === 'xml' ? parseXml(text) : format === 'json' ? parseJson(text) : parseYaml(text);
  return {
    format,
    document: result.document,
    errors: result.errors,
    version: versionFromAst(result.document, text) ?? detectVersionIn(text, format),
  };
}
