/** Автодополнение во вкладках Edit: LLD-макросы, формулы, JavaScript. */
import type * as vscodeNs from 'vscode';
import { lldMacros, suggest } from '../core/complete/suggest';

/** Макросы объекта по URI вкладки; заполняет редактор скриптов. */
export const scriptMacros = new Map<string, string[]>();

export function completeScript(
  vscode: typeof vscodeNs,
  document: vscodeNs.TextDocument,
  position: vscodeNs.Position,
): vscodeNs.CompletionItem[] {
  const keys = vscode.workspace.textDocuments
    .filter((d) => d.getText().includes('zabbix_export'))
    .flatMap((d) => [...d.getText().matchAll(/^\s*(?:- )?key: ['"]?(.+?)['"]?\s*$/gm)])
    .map((m) => m[1]!);
  const macros = [
    ...new Set([
      ...(scriptMacros.get(document.uri.toString()) ?? []),
      ...lldMacros(document.getText()),
    ]),
  ];
  const before = document.lineAt(position.line).text.slice(0, position.character);
  const language = document.uri.path.endsWith('.js') ? 'javascript' : 'formula';
  const found = suggest(before, language, { macros, keys });
  return (found?.options ?? []).map((value) => {
    const item = new vscode.CompletionItem(value, vscode.CompletionItemKind.Value);
    item.range = new vscode.Range(position.translate(0, -found!.typed.length), position);
    return item;
  });
}
