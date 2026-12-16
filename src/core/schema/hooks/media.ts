/**
 * Порт хуков медиатипов C50/C64ImportValidator: `validateMediaTypeParameters`
 * и строители `getMediaTypeParametersExtendedRules` (5.0 – параметр script
 * строкой; 6.4 – карта sortorder/value) для тега `parameters`.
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

export type MediaTypeParametersRules = (data: ValueMapNode) => Rule;

/** `getMediaTypeParametersExtendedRules@28092d72` (C50, схемы 5.0–6.2) – ex_rules `parameters`. */
export function getMediaTypeParametersExtendedRules50(data: ValueMapNode): Rule {
  const type = scalarAt(data, 'type');
  if (eq(type, XML_NAME.SCRIPT) || eq(type, XML_VALUE.MEDIA_TYPE_SCRIPT)) {
    // 5.0: параметры script – строка (карта sortorder/value появилась в 6.4).
    return {
      type: XML.INDEXED_ARRAY,
      prefix: 'parameter',
      rules: { parameter: { type: XML.STRING } },
    };
  }
  if (eq(type, XML_NAME.WEBHOOK) || eq(type, XML_VALUE.MEDIA_TYPE_WEBHOOK)) {
    return {
      type: XML.INDEXED_ARRAY,
      prefix: 'parameter',
      rules: {
        parameter: {
          type: XML.ARRAY,
          rules: {
            name: { type: XML.STRING | XML.REQUIRED },
            value: { type: XML.STRING, default: '' },
          },
        },
      },
    };
  }
  return { type: XML.ARRAY, rules: {} };
}

/** `getMediaTypeParametersExtendedRules@94741f66` (C64) – ex_rules `parameters`. */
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

/**
 * `validateMediaTypeParameters@6a900ba3` (C50) – ex_validate `parameters`.
 * Тело не менялось с 5.0, но вызывается метод переопределяемый в потомках:
 * строитель правил передаёт реестр конкретной версии (5.0–6.2 и 6.4+).
 */
export function validateMediaTypeParameters(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
  builder: MediaTypeParametersRules,
): ValueNode {
  api.validate(builder(parent ?? emptyMap()), value, path);
  return value;
}
