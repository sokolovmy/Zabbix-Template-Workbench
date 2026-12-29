import * as fs from 'node:fs';
import { missingReferences } from '../core/semantic';
import * as path from 'node:path';
import type {
  Diagnostic as ContractDiagnostic,
  Rule,
  ValidateContext,
} from '../../docs/contracts/diagnostics';
import type { AstDocumentNode, AstEntryNode, AstNode } from '../../docs/contracts/ast';
import { XML } from '../../docs/contracts/diagnostics';
import { validateRules } from '../core/rules/engine';
import { unsetLegacyScreens } from '../core/rules/prepare';
import { valueFromAst } from '../core/rules/ast';
import { isSupportedVersion, detectVersion, isZabbixExport } from '../core/versions';
import { parseDocument, isZabbixDocument } from '../core/document';
import { schemaHooks } from '../core/schema/hooks';

export { detectVersion, isZabbixExport };

const DEBOUNCE_MS = 250;
const SOURCE = 'zabbix';

const schemaCache = new Map<string, Rule>();

function loadSchema(version: string, schemasDir: string): Rule {
  const cached = schemaCache.get(version);
  if (cached) return cached;
  const file = path.join(schemasDir, `${version}.json`);
  const schema = JSON.parse(fs.readFileSync(file, 'utf8')) as Rule;
  schemaCache.set(version, schema);
  return schema;
}

function rootRule(version: string, schemasDir: string): Rule {
  const schema = loadSchema(version, schemasDir);
  return {
    type: XML.ARRAY,
    rules: { zabbix_export: { ...schema, type: schema.type | XML.REQUIRED } },
  };
}

export interface ContractDiagnosticsResult {
  diagnostics: ContractDiagnostic[];
  version: string | null;
  parseErrors: { message: string; line: number }[];
}

export function validateDocumentCore(
  text: string,
  schemasDir: string,
  languageId?: string,
): ContractDiagnosticsResult {
  // X2a: единый слой «формат документа» – yaml/xml/json.
  const info = parseDocument(text, languageId);
  const root = zabbixExportEntry(info.document);
  if (!root) {
    return { diagnostics: [], version: info.version, parseErrors: [] };
  }
  if (!info.version) {
    // X1: zabbix_export без версии – схема не выбирается, но файл всё равно
    // zabbix-шаблон: диагностику «нет версии» с позицией ключа показываем.
    return {
      diagnostics: [
        {
          code: 'missing-version',
          severity: 'error',
          message: 'Invalid tag "/zabbix_export": the tag "version" is missing.',
          path: '/zabbix_export',
          tag: 'version',
          range: root.keyRange,
        },
      ],
      version: null,
      parseErrors: [],
    };
  }
  if (!isSupportedVersion(info.version)) {
    return {
      diagnostics: [
        {
          code: 'internal-error',
          severity: 'error',
          message: `Unsupported Zabbix version "${info.version}". Supported: 5.0, 5.2, 5.4, 6.0, 6.2, 6.4, 7.0, 7.2, 7.4, 8.0, 8.2.`,
          path: '/',
          tag: null,
          range: childValueRange(root.value, 'version'),
        },
      ],
      version: info.version,
      parseErrors: [],
    };
  }
  const diagnostics: ContractDiagnostic[] = [];
  // Одна синтаксическая ошибка порождает каскад: показываем только первую.
  for (const err of info.errors.slice(0, 1)) {
    diagnostics.push({
      code: 'internal-error',
      severity: 'error',
      message: err.message,
      path: '/',
      tag: null,
      range: err.range,
    });
  }
  if (info.errors.length === 0) {
    // V3: `screens` удаляется из проверки для 5.0/5.2 (порт CImportValidator::validate).
    const value = unsetLegacyScreens(info.version, valueFromAst(info.document));
    const ctx: ValidateContext = {
      format: info.format,
      strict: true,
      preview: true,
      hooks: schemaHooks(info.version),
    };
    const result = validateRules(rootRule(info.version, schemasDir), value, '/', ctx);
    diagnostics.push(...result.diagnostics);
  }
  return {
    diagnostics,
    version: info.version,
    parseErrors: info.errors.map((e) => ({ message: e.message, line: e.line })),
  };
}

/** Запись `zabbix_export` в корне документа (null – файл не zabbix). */
function zabbixExportEntry(document: AstDocumentNode): AstEntryNode | null {
  const root = document.root;
  if (root.kind !== 'mapping') return null;
  for (const entry of root.entries) {
    if (String(entry.key.value) === 'zabbix_export') return entry;
  }
  return null;
}

/** Диапазон значения тега `tag` внутри map-узла (null – тега нет). */
function childValueRange(node: AstNode, tag: string): { start: number; end: number } | null {
  if (node.kind !== 'mapping') return null;
  for (const entry of node.entries) {
    if (String(entry.key.value) === tag) {
      return entry.value.valueRange ?? entry.value.range;
    }
  }
  return null;
}

type Timer = ReturnType<typeof setTimeout>;

export function createDiagnosticsProvider(
  vscode: typeof import('vscode'),
  extensionPath: string,
): {
  collection: import('vscode').DiagnosticCollection;
  handleOpen: (doc: import('vscode').TextDocument) => void;
  handleChange: (doc: import('vscode').TextDocument) => void;
  handleClose: (doc: import('vscode').TextDocument) => void;
  dispose: () => void;
} {
  const schemasDir = path.join(extensionPath, 'schemas');
  const collection = vscode.languages.createDiagnosticCollection('zabbix');
  const timers = new Map<string, Timer>();

  function toVscodeDiagnostic(
    diag: ContractDiagnostic,
    document: import('vscode').TextDocument,
  ): import('vscode').Diagnostic {
    const severity =
      diag.severity === 'error'
        ? vscode.DiagnosticSeverity.Error
        : diag.severity === 'warning'
          ? vscode.DiagnosticSeverity.Warning
          : vscode.DiagnosticSeverity.Information;
    // X1: смещения UTF-16 из контракта – в позиции документа.
    const range = diag.range
      ? new vscode.Range(document.positionAt(diag.range.start), document.positionAt(diag.range.end))
      : new vscode.Range(0, 0, 0, 0);
    const d = new vscode.Diagnostic(range, diag.message, severity);
    d.source = SOURCE;
    d.code = diag.code;
    return d;
  }

  function schedule(document: import('vscode').TextDocument): void {
    const key = document.uri.toString();
    const existing = timers.get(key);
    if (existing) clearTimeout(existing);
    const version = document.version;
    const timer = setTimeout(() => {
      timers.delete(key);
      if (document.version !== version) return;
      const result = validateDocumentCore(document.getText(), schemasDir, document.languageId);
      const text = document.getText();
      const missing =
        result.version !== null && result.parseErrors.length === 0
          ? missingReferences(text, result.version)
          : [];
      collection.set(
        document.uri,
        [...result.diagnostics, ...missing].map((d) => toVscodeDiagnostic(d, document)),
      );
    }, DEBOUNCE_MS);
    timers.set(key, timer);
  }

  function cancel(document: import('vscode').TextDocument): void {
    const key = document.uri.toString();
    const timer = timers.get(key);
    if (timer) {
      clearTimeout(timer);
      timers.delete(key);
    }
  }

  return {
    collection,
    handleOpen: (doc) => {
      if (!isZabbixDocument(doc.getText())) return;
      schedule(doc);
    },
    handleChange: (doc) => {
      if (!isZabbixDocument(doc.getText())) {
        cancel(doc);
        collection.delete(doc.uri);
        return;
      }
      schedule(doc);
    },
    handleClose: (doc) => {
      cancel(doc);
      collection.delete(doc.uri);
    },
    dispose: () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      collection.dispose();
    },
  };
}
