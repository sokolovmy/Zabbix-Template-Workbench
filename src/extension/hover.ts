/**
 * VS Code hover provider для Zabbix-шаблонов (карточка E2).
 * Показывает метаданные полей из `metadata/fields.json`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FieldMetadata, LoadFieldMetadata } from '../../docs/contracts/complete';
import { loadFieldMetadata } from '../core/complete';
import { DOCUMENT_SELECTOR } from '../core/document';
import { detectVersion, isZabbixExport } from './diagnostics';

let metadataCache: Map<string, FieldMetadata> | null = null;

function getMetadata(extensionPath: string): Map<string, FieldMetadata> {
  if (metadataCache) return metadataCache;
  const file = path.join(extensionPath, 'metadata', 'fields.json');
  if (!fs.existsSync(file)) {
    metadataCache = new Map();
    return metadataCache;
  }
  const json = fs.readFileSync(file, 'utf8');
  metadataCache = loadFieldMetadata(json);
  return metadataCache;
}

/**
 * Определение текущего поля по позиции.
 */
function getCurrentField(text: string, position: number): string | null {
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
  return key.replace(/^['"]|['"]$/g, '');
}

/**
 * Определение пути к полю для поиска в метаданных.
 */
function getFieldPath(text: string, position: number): string {
  const lineStart = findLineStart(text, position);
  const line = text.slice(lineStart, position);
  const indent = line.length - line.trimStart().length;

  // Упрощённая навигация: indent / 2 = глубина
  const depth = Math.floor(indent / 2);
  const parts: string[] = ['zabbix_export'];

  // Для упрощения: возвращаем только имя поля
  const field = getCurrentField(text, position);
  if (field) parts.push(field);

  return parts.join('.');
}

function findLineStart(text: string, position: number): number {
  for (let i = position - 1; i >= 0; i--) {
    if (text[i] === '\n') return i + 1;
  }
  return 0;
}

/**
 * Создание VS Code hover provider.
 */
export function createHoverProvider(
  vscode: typeof import('vscode'),
  extensionPath: string,
): import('vscode').Disposable {
  const provider: import('vscode').HoverProvider = {
    provideHover(
      document: import('vscode').TextDocument,
      position: import('vscode').Position,
      _token: import('vscode').CancellationToken,
    ): import('vscode').ProviderResult<import('vscode').Hover> {
      const text = document.getText();
      if (!isZabbixExport(text)) return null;

      const version = detectVersion(text);
      if (!version) return null;

      const offset = document.offsetAt(position);
      const fieldPath = getFieldPath(text, offset);
      const metadata = getMetadata(extensionPath);

      // Ищем метаданные по пути
      let meta: FieldMetadata | undefined;
      for (const [key, value] of metadata) {
        if (fieldPath.endsWith(key)) {
          meta = value;
          break;
        }
      }

      if (!meta) return null;

      const md = new vscode.MarkdownString();
      md.appendMarkdown(`**${fieldPath.split('.').pop()}**\n\n`);
      md.appendMarkdown(`${meta.description}\n\n`);
      md.appendMarkdown(`- **Type:** ${meta.valueType}\n`);
      md.appendMarkdown(`- **Required:** ${meta.required ? 'Yes' : 'No'}\n`);
      if (meta.constants && meta.constants.length > 0) {
        md.appendMarkdown(`- **Values:** ${meta.constants.join(', ')}\n`);
      }
      if (meta.docUrl) {
        md.appendMarkdown(`\n[Documentation](${meta.docUrl})`);
      }

      const range = document.getWordRangeAtPosition(position);
      return new vscode.Hover(md, range);
    },
  };

  const selector = DOCUMENT_SELECTOR;
  return vscode.languages.registerHoverProvider(selector, provider);
}
