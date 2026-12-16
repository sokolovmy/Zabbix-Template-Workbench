/**
 * Порт `validateScreenItemResource@ad714ed7` (C50, карточка V3; схема только
 * 5.0): правила тега `resource` screen_item зависят от `resourcetype`/`style`.
 */
import type {
  HookApi,
  Rule,
  ValueMapNode,
  ValueNode,
} from '../../../../docs/contracts/diagnostics';
import { XML } from '../../../../docs/contracts/diagnostics';
import { SCREEN_RESOURCE_TYPE, TIME_TYPE } from './constants';
import { eq, scalarAt, zbxIsInt } from './php';

const nameHost = (): Rule => ({
  type: XML.ARRAY,
  rules: {
    name: { type: XML.STRING | XML.REQUIRED },
    host: { type: XML.STRING | XML.REQUIRED },
  },
});

const keyHost = (): Rule => ({
  type: XML.ARRAY,
  rules: {
    key: { type: XML.STRING | XML.REQUIRED },
    host: { type: XML.STRING | XML.REQUIRED },
  },
});

/**
 * ex_validate `resource`. Не-целый (или отсутствующий) `resourcetype` и
 * неизвестный тип – данные без изменений; CLOCK проверяется только со стилем
 * HOST (дальше – fallthrough, как в PHP: «break; is not missing here»).
 */
export function validateScreenItemResource(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  if (parent === null) return value;
  const resourceType = scalarAt(parent, 'resourcetype');
  if (!zbxIsInt(resourceType)) return value;

  let rules: Rule;
  switch (Number(resourceType)) {
    case SCREEN_RESOURCE_TYPE.GRAPH:
    case SCREEN_RESOURCE_TYPE.LLD_GRAPH:
      rules = nameHost();
      break;

    case SCREEN_RESOURCE_TYPE.CLOCK:
      if (!eq(scalarAt(parent, 'style'), TIME_TYPE.HOST)) return value;
    // fallthrough

    case SCREEN_RESOURCE_TYPE.SIMPLE_GRAPH:
    case SCREEN_RESOURCE_TYPE.LLD_SIMPLE_GRAPH:
    case SCREEN_RESOURCE_TYPE.PLAIN_TEXT:
      rules = keyHost();
      break;

    default:
      return value;
  }

  api.validate(rules, value, path);
  return value;
}
