/**
 * Порт `validateDateTime@30cd2fc6` (C50, карточка V3): формат тега `date`
 * (`YYYY-MM-DDThh:mm:ssZ`); схемы 5.0–6.2 (в 6.4 тег `date` удалён).
 */
import type { HookApi, ValueMapNode, ValueNode } from '../../../../docs/contracts/diagnostics';

const DATE_RE =
  /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[1-2][0-9]|3[01])T(2[0-3]|[01][0-9]):[0-5][0-9]:[0-5][0-9]Z$/;

/**
 * ex_validate `date`. В PHP до хука доходит только строка (проверка `type`
 * бросает раньше); коллектор доходит и с не-строкой – тогда формат не
 * проверяем (об ошибке типа уже сообщил движок).
 */
export function validateDateTime(
  value: ValueNode,
  _parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  if (value.kind === 'scalar' && typeof value.value === 'string' && !DATE_RE.test(value.value)) {
    api.error(path, '"YYYY-MM-DDThh:mm:ssZ" is expected', 'date-format');
  }
  return value;
}
