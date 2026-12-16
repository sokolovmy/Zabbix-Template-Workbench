import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  Diagnostic as ContractDiagnostic,
  Rule,
  ValidateContext,
} from '../../docs/contracts/diagnostics';
import { XML } from '../../docs/contracts/diagnostics';
import { validateRules } from '../core/rules/engine';
import { unsetLegacyScreens } from '../core/rules/prepare';
import { valueFromAst } from '../core/rules/ast';
import { parseYaml } from '../core/parse/yaml';
import { isSupportedVersion, detectVersion, isZabbixExport } from '../core/versions';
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

export function validateDocumentCore(text: string, schemasDir: string): ContractDiagnosticsResult {
  const version = detectVersion(text);
  if (!version) {
    return { diagnostics: [], version: null, parseErrors: [] };
  }
  if (!isSupportedVersion(version)) {
    return {
      diagnostics: [
        {
          code: 'internal-error',
          severity: 'error',
          message: `Unsupported Zabbix version "${version}". Supported: 5.0, 5.2, 5.4, 6.0, 6.2, 6.4, 7.0, 7.2, 7.4, 8.0, 8.2.`,
          path: '/',
          tag: null,
          range: null,
        },
      ],
      version,
      parseErrors: [],
    };
  }
  const { document, errors: parseErrors } = parseYaml(text);
  const diagnostics: ContractDiagnostic[] = [];
  for (const err of parseErrors) {
    diagnostics.push({
      code: 'internal-error',
      severity: 'error',
      message: err.message,
      path: '/',
      tag: null,
      range: null,
    });
  }
  if (parseErrors.length === 0) {
    // V3: `screens` удаляется из проверки для 5.0/5.2 (порт CImportValidator::validate).
    const value = unsetLegacyScreens(version, valueFromAst(document));
    const ctx: ValidateContext = {
      format: 'yaml',
      strict: true,
      preview: true,
      hooks: schemaHooks(version),
    };
    const result = validateRules(rootRule(version, schemasDir), value, '/', ctx);
    diagnostics.push(...result.diagnostics);
  }
  return {
    diagnostics,
    version,
    parseErrors: parseErrors.map((e) => ({ message: e.message, line: e.line })),
  };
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

  function toVscodeDiagnostic(diag: ContractDiagnostic): import('vscode').Diagnostic {
    const severity =
      diag.severity === 'error'
        ? vscode.DiagnosticSeverity.Error
        : vscode.DiagnosticSeverity.Information;
    const range = new vscode.Range(0, 0, 0, 0);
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
      const result = validateDocumentCore(document.getText(), schemasDir);
      collection.set(document.uri, result.diagnostics.map(toVscodeDiagnostic));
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
      if (!isZabbixExport(doc.getText())) return;
      schedule(doc);
    },
    handleChange: (doc) => {
      if (!isZabbixExport(doc.getText())) {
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
