/**
 * Команда «Удалить объект» (карточка F4): план каскадного удаления →
 * подтверждение → один `WorkspaceEdit` (один Ctrl+Z откатывает всё).
 *
 * План строится ядром (`core/delete`, контракт F4) по тексту документа. Если
 * план шире выбранного объекта – модальное окно с группами «Will be deleted» и
 * «Will be modified» (количество и имена) плюс формулы вычисляемых айтемов,
 * которые перестанут работать; без подтверждения ничего не меняется.
 */
import * as path from 'node:path';
import type * as vscodeNs from 'vscode';
import type { DeletePlan } from '../../docs/contracts/delete';
import { planDeletion } from '../core/delete';
import { applyEdits } from '../core/edit';
import { nodeAtOffset } from '../core/form/locate';
import { parseDocument } from '../core/document';

/** Вид объекта в плане → подпись в диалоге. */
const KIND_LABEL: Record<string, string> = {
  'template': 'template',
  'host': 'host',
  'item': 'item',
  'item-prototype': 'item prototype',
  'lld': 'LLD',
  'trigger': 'trigger',
  'trigger-prototype': 'trigger prototype',
  'host-prototype': 'host prototype',
  'discovery-prototype': 'LLD prototype',
  'graph': 'graph',
  'graph-prototype': 'graph prototype',
  'dashboard': 'dashboard',
  'valuemap': 'value map',
};

/** Имян на группу в диалоге; больше – «…и ещё N». */
const MAX_NAMES = 20;

/** План шире цели: нужны другие объекты или изменения ссылок. */
export function isBroader(plan: DeletePlan): boolean {
  return plan.deletions.length > 1 || plan.modifications.length > 0 || plan.formulas.length > 0;
}

function capNames(lines: string[]): string[] {
  if (lines.length <= MAX_NAMES) {
    return lines;
  }
  return [...lines.slice(0, MAX_NAMES), `…and ${lines.length - MAX_NAMES} more`];
}

/** Текст модального окна: группы «Will be deleted»/«Will be modified» + формулы. */
export function formatDeleteMessage(plan: DeletePlan): string {
  const parts: string[] = [];
  const del = plan.deletions.map(
    (d) => `- ${KIND_LABEL[d.kind] ?? d.kind}: ${d.name || '<unnamed>'}`,
  );
  parts.push(`**Will be deleted (${plan.deletions.length}):**`, ...capNames(del));
  if (plan.modifications.length > 0) {
    const mod = plan.modifications.map((m) => `- ${m.name || '<unnamed>'}: ${m.detail}`);
    parts.push(`**Will be modified (${plan.modifications.length}):**`, ...capNames(mod));
  }
  if (plan.formulas.length > 0) {
    const f = plan.formulas.map((x) => `- ${x.name || '<unnamed>'}: ${x.detail}`);
    parts.push(
      `**Formulas that will stop working (${plan.formulas.length}):**`,
      ...capNames(f),
    );
  }
  return parts.join('\n');
}

export interface DeleteProvider {
  /** Удалить объект по ID узла модели; `doc` – документ (иначе активный). */
  deleteNode: (nodeId: string, doc?: vscodeNs.TextDocument) => Promise<void>;
  /** Удалить объект под курсором активного редактора. */
  deleteAtCursor: () => Promise<void>;
  handleOpen: (doc: vscodeNs.TextDocument) => void;
  handleChange: (doc: vscodeNs.TextDocument) => void;
  handleClose: (doc: vscodeNs.TextDocument) => void;
}

export function createDeleteProvider(
  vscode: typeof import('vscode'),
  extensionPath: string,
): DeleteProvider {
  const schemasDir = path.join(extensionPath, 'schemas');

  let activeDoc: vscodeNs.TextDocument | null = null;

  function handleOpen(doc: vscodeNs.TextDocument): void {
    if (parseDocument(doc.getText(), doc.languageId).version !== null) {
      activeDoc = doc;
    }
  }

  function handleChange(doc: vscodeNs.TextDocument): void {
    if (activeDoc === doc && parseDocument(doc.getText(), doc.languageId).version === null) {
      activeDoc = null;
    }
  }

  function handleClose(doc: vscodeNs.TextDocument): void {
    if (activeDoc === doc) {
      activeDoc = null;
    }
  }

  async function deleteNode(nodeId: string, doc?: vscodeNs.TextDocument): Promise<void> {
    const target = doc ?? activeDoc;
    if (target === null) {
      return;
    }
    const text = target.getText();
    const version = parseDocument(text, target.languageId).version;
    if (version === null) {
      return;
    }
    const plan = planDeletion(text, version, { nodeId });
    if (plan.notFound) {
      void vscode.window.showWarningMessage('Object not found.');
      return;
    }
    if (isBroader(plan)) {
      const choice = await vscode.window.showWarningMessage(
        formatDeleteMessage(plan),
        { modal: true },
        'Delete',
        'Cancel',
      );
      if (choice !== 'Delete') {
        return;
      }
    }
    const result = applyEdits(text, plan.ops, { schemasDir, version });
    if (result.replacements.length === 0) {
      void vscode.window.showWarningMessage('Deletion was not applied.');
      return;
    }
    const edit = new vscode.WorkspaceEdit();
    for (const rep of result.replacements) {
      const range = new vscode.Range(
        target.positionAt(rep.range.start),
        target.positionAt(rep.range.end),
      );
      edit.replace(target.uri, range, rep.newText);
    }
    const ok = await vscode.workspace.applyEdit(edit);
    if (!ok) {
      return;
    }
    if (result.skipped.length > 0) {
      const details = result.skipped.map((s) => `${s.path.join('.')} (${s.reason})`).join('; ');
      void vscode.window.showWarningMessage(`Not applied: ${details}`);
    }
  }

  async function deleteAtCursor(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined) {
      return;
    }
    const nodeId = nodeAtOffset(
      editor.document.getText(),
      editor.document.offsetAt(editor.selection.active),
    );
    if (nodeId === null) {
      void vscode.window.showWarningMessage('The cursor is not inside an object.');
      return;
    }
    await deleteNode(nodeId, editor.document);
  }

  return { deleteNode, deleteAtCursor, handleOpen, handleChange, handleClose };
}
