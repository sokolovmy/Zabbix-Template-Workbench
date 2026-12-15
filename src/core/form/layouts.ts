/**
 * Реестр раскладок форм (карточка F2): вид узла модели → раскладка (контракт
 * F1). Пока реализована раскладка item (F1, сессия 1); остальные виды появятся
 * в следующих сессиях F1 – для них форма показывает заглушку.
 */
import type { FormKind, FormLayout } from '../../../docs/contracts/view';
import { itemLayout } from '../forms/item.layout';

/** Вид узла модели (контракт T1) → вид формы (контракт F1). */
export function formKindForNodeKind(nodeKind: string): FormKind | null {
  switch (nodeKind) {
    case 'item':
      return 'item';
    case 'item-prototype':
      return 'item-prototype';
    case 'trigger':
      return 'trigger';
    case 'trigger-prototype':
      return 'trigger-prototype';
    case 'template':
      return 'template';
    case 'lld':
      return 'discovery-rule';
    case 'discovery-prototype':
      return 'discovery-prototype';
    case 'host-prototype':
      return 'host-prototype';
    default:
      return null;
  }
}

/** Раскладка для вида формы; null – раскладка ещё не реализована. */
export function layoutForKind(kind: FormKind): FormLayout | null {
  switch (kind) {
    case 'item':
      return itemLayout;
    default:
      return null;
  }
}
