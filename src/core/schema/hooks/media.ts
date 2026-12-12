/**
 * Порт хуков медиатипов C50/C64ImportValidator: `validateMediaTypeParameters`
 * и `getMediaTypeParametersExtendedRules` (версия 6.4) для тега `parameters`.
 */
import type {
  HookApi,
  Rule,
  ValueMapNode,
  ValueNode,
} from '../../../../docs/contracts/diagnostics';
import { XML } from '../../../../docs/contracts/diagnostics';
import { XML_NAME, XML_VALUE } from './constants';
import { emptyMap, eq, scalarAt } from './php';

/** `getMediaTypeParametersExtendedRules(array $data)` (C64) – ex_rules `parameters`. */
export function getMediaTypeParametersExtendedRules(data: ValueMapNode): Rule {
  const type = scalarAt(data, 'type');
  const parameter = (nameTag: 'name' | 'sortorder'): Rule => ({
    type: XML.INDEXED_ARRAY,
    prefix: 'parameter',
    rules: {
      parameter: {
        type: XML.ARRAY,
        rules: {
          [nameTag]: { type: XML.STRING | XML.REQUIRED },
          value: { type: XML.STRING, default: '' },
        },
      },
    },
  });
  if (eq(type, XML_NAME.SCRIPT) || eq(type, XML_VALUE.MEDIA_TYPE_SCRIPT)) {
    return parameter('sortorder');
  }
  if (eq(type, XML_NAME.WEBHOOK) || eq(type, XML_VALUE.MEDIA_TYPE_WEBHOOK)) {
    return parameter('name');
  }
  return { type: XML.ARRAY, rules: {} };
}

/** `validateMediaTypeParameters($data, ?array $parent_data, $path)` – ex_validate `parameters`. */
export function validateMediaTypeParameters(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  api.validate(getMediaTypeParametersExtendedRules(parent ?? emptyMap()), value, path);
  return value;
}
