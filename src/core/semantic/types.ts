/**
 * S2: внутренние типы прохода – ссылка до проставления пути и запись об
 * поле `uuid` (значение, позиция, namespace для проверки дубликатов).
 */
import type { ReferenceKind, ReferenceTarget, RefRange } from '../../../docs/contracts/refs';

/** Ссылка без пути (путь проставляет обход в `collect.ts`). */
export interface PendingReference {
  kind: ReferenceKind;
  range: RefRange;
  target: ReferenceTarget;
  parts?: { hostRange: RefRange | null; itemRange: RefRange };
}

/** Ссылка на айтем из выражения/формулы (kind фиксирован). */
export type ExpressionItemRef = PendingReference & {
  kind: 'expression_item' | 'formula_item';
};

/** Поле `uuid`: namespace – группа уникальности (item/trigger/graph/…). */
export interface UuidEntry {
  uuid: string;
  range: RefRange;
  path: string;
  namespace: string;
}
