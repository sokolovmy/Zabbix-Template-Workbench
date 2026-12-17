/**
 * Команда «Удалить объект» (карточка F4): план каскадного удаления →
 * подтверждение → один `WorkspaceEdit` (один Ctrl+Z откатывает всё).
 *
 * План строится ядром (`core/delete`, контракт F4) по тексту документа. Если
 * план шире выбранного объекта – модальное окно с группами «Будет удалено» и
 * «Будет изменено» (количество и имена) плюс формулы вычисляемых айтемов,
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
  'template': 'шаблон',
  'host': 'хост',
  'item': 'айтем',
  'item-prototype': 'прототип айтема',
  'lld': 'LLD',
  'trigger': 'триггер',
  'trigger-prototype': 'прототип триггера',
  'host-prototype': 'прототип хоста',
  'discovery-prototype': 'прототип LLD',
  'graph': 'граф',
  'graph-prototype': 'прототип графа',
  'dashboard': 'дашборд',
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
  return [...lines.slice(0, MAX_NAMES), `…и ещё ${lines.length - MAX_NAMES}`];
}

/** Текст модального окна: группы «Будет удалено»/«Будет изменено» + формулы. */
export function formatDeleteMessage(plan: DeletePlan): string {
  const parts: string[] = [];
  const del = plan.deletions.map(
    (d) => `- ${KIND_LABEL[d.kind] ?? d.kind}: ${d.name || '<без имени>'}`,
  );
  parts.push(`**Будет удалено (${plan.deletions.length}):**`, ...capNames(del));
  if (plan.modifications.length > 0) {
    const mod = plan.modifications.map((m) => `- ${m.name || '<без имени>'}: ${m.detail}`);
    parts.push(`**Будет изменено (${plan.modifications.length}):**`, ...capNames(mod));
  }
  if (plan.formulas.length > 0) {
    const f = plan.formulas.map((x) => `- ${x.name || '<без имени>'}: ${x.detail}`);
    parts.push(
      `**Формулы, которые перестанут работать (${plan.formulas.length}):**`,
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
      void vscode.window.showWarningMessage('Объект не найден.');
      return;
    }
    if (isBroader(plan)) {
      const choice = await vscode.window.showWarningMessage(
        formatDeleteMessage(plan),
        { modal: true },
        'Удалить',
        'Отмена',
      );
      if (choice !== 'Удалить') {
        return;
      }
    }
    const result = applyEdits(text, plan.ops, { schemasDir, version });
    if (result.replacements.length === 0) {
      void vscode.window.showWarningMessage('Удаление не применено.');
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
      void vscode.window.showWarningMessage(`Не применено: ${details}`);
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
      void vscode.window.showWarningMessage('Курсор не внутри объекта.');
      return;
    }
    await deleteNode(nodeId, editor.document);
  }

  return { deleteNode, deleteAtCursor, handleOpen, handleChange, handleClose };
}
