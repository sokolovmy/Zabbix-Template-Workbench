/**
 * Порт хуков карт C50ImportValidator (`requiredMapElement`, `validateMapElements`,
 * `getMapElementsExtendedRules`): selement.elements из схем 5.0–8.2.
 */
import type {
  HookApi,
  Rule,
  ValueMapNode,
  ValueNode,
} from '../../../../docs/contracts/diagnostics';
import { XML } from '../../../../docs/contracts/diagnostics';
import { SYSMAP_ELEMENT_TYPE } from './constants';
import { emptyMap, eq, scalarAt, zbxIsInt } from './php';

/**
 * `requiredMapElement(?array $parent_data = null)` – ex_required элементов карты.
 * Аргумент `ex_required` в PHP – карта, содержащая тег (selement).
 */
export function requiredMapElement(data: ValueMapNode): boolean {
  const elementtype = scalarAt(data, 'elementtype');
  if (!zbxIsInt(elementtype)) return false;
  const n = Number(typeof elementtype === 'string' ? elementtype : Number(elementtype));
  return (
    n === SYSMAP_ELEMENT_TYPE.HOST ||
    n === SYSMAP_ELEMENT_TYPE.MAP ||
    n === SYSMAP_ELEMENT_TYPE.TRIGGER ||
    n === SYSMAP_ELEMENT_TYPE.HOST_GROUP
  );
}

/** `getMapElementsExtendedRules(array $data)` – ex_rules; структура элементов по `elementtype`. */
export function getMapElementsExtendedRules(data: ValueMapNode): Rule {
  const element = (rules: Record<string, Rule>): Rule => ({
    type: XML.INDEXED_ARRAY,
    prefix: 'element',
    rules: { element: { type: XML.ARRAY, rules } },
  });
  if (data.entries.has('elementtype')) {
    const elementtype = scalarAt(data, 'elementtype');
    if (eq(elementtype, SYSMAP_ELEMENT_TYPE.HOST)) {
      return element({ host: { type: XML.STRING | XML.REQUIRED } });
    }
    if (
      eq(elementtype, SYSMAP_ELEMENT_TYPE.MAP) ||
      eq(elementtype, SYSMAP_ELEMENT_TYPE.HOST_GROUP)
    ) {
      return element({ name: { type: XML.STRING | XML.REQUIRED } });
    }
    if (eq(elementtype, SYSMAP_ELEMENT_TYPE.TRIGGER)) {
      return element({
        description: { type: XML.STRING | XML.REQUIRED },
        expression: { type: XML.STRING | XML.REQUIRED },
        recovery_expression: { type: XML.STRING | XML.REQUIRED },
      });
    }
    // IMAGE и неизвестное значение – как default: пустой XML_ARRAY.
  }
  return { type: XML.ARRAY, rules: {} };
}

/** `validateMapElements($data, ?array $parent_data, $path)` – ex_validate тега `elements`. */
export function validateMapElements(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  api.validate(getMapElementsExtendedRules(parent ?? emptyMap()), value, path);
  return value;
}
