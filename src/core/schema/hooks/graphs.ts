/**
 * Порт хуков графиков C50/C62ImportValidator: `validateGraphItems`,
 * `validateYMinItem`/`validateYMaxItem` (6.2) и их строители правил.
 */
import type {
  HookApi,
  Rule,
  ValueMapNode,
  ValueNode,
} from '../../../../docs/contracts/diagnostics';
import { XML } from '../../../../docs/contracts/diagnostics';
import { GRAPH_YAXIS_TYPE, XML_NAME } from './constants';
import { emptyMap, eq, isEmptyData, scalarAt } from './php';

/**
 * `validateGraphItems(array $data, ...)` – ex_validate `graph_items`:
 * пустой список граф-элементов PHP считает отсутствием тега `graph_item`.
 */
export function validateGraphItems(
  value: ValueNode,
  _parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  if (isEmptyData(value)) {
    api.error(path, 'the tag "graph_item" is missing', 'missing-tag', 'graph_item');
  }
  return value;
}

/** Общие строители `y[min|max]_item_1`: правило зависит от `y[mini]_type_1`. */
function yItemRules(type: ValueMapNode, key: 'ymin_type_1' | 'ymax_type_1'): Rule {
  const value = type.entries.has(key) ? scalarAt(type, key) : GRAPH_YAXIS_TYPE.CALCULATED;
  if (eq(value, GRAPH_YAXIS_TYPE.ITEM_VALUE) || eq(value, XML_NAME.ITEM)) {
    return {
      type: XML.ARRAY,
      rules: {
        host: { type: XML.STRING | XML.REQUIRED },
        key: { type: XML.STRING | XML.REQUIRED },
      },
    };
  }
  return { type: XML.ARRAY, rules: {} };
}

/** `getYMinItemExtendedRules(array $data)` (C62) – ex_rules `ymin_item_1`. */
export function getYMinItemExtendedRules(data: ValueMapNode): Rule {
  return yItemRules(data, 'ymin_type_1');
}

/** `getYMaxItemExtendedRules(array $data)` (C62) – ex_rules `ymax_item_1`. */
export function getYMaxItemExtendedRules(data: ValueMapNode): Rule {
  return yItemRules(data, 'ymax_type_1');
}

function validateYItem(
  field: 'ymin_type_1' | 'ymax_type_1',
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  api.validate(yItemRules(parent ?? emptyMap(), field), value, path);
  return value;
}

/** `validateYMinItem($data, ?array $parent_data, $path)` (C62) – ex_validate `ymin_item_1`. */
export function validateYMinItem(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  return validateYItem('ymin_type_1', value, parent, path, api);
}

/** `validateYMaxItem($data, ?array $parent_data, $path)` (C62) – ex_validate `ymax_item_1`. */
export function validateYMaxItem(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  return validateYItem('ymax_type_1', value, parent, path, api);
}
