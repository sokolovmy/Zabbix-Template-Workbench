/**
 * Порт хуков дашбордов C52/C70/C80ImportValidator: `validateWidgetFieldValue`
 * (один id на все версии) и `getWidgetFieldValueExtendedRules` (правила поля
 * `value` различаются 5.2–6.4, 7.0–7.4 и 8.0+ – поля MAP…USER и GROUP).
 */
import type {
  HookApi,
  Rule,
  ValueMapNode,
  ValueNode,
} from '../../../../docs/contracts/diagnostics';
import { XML } from '../../../../docs/contracts/diagnostics';
import { WIDGET_FIELD_TYPE_NAME as N, WIDGET_FIELD_TYPE_VALUE as V } from './constants';
import { emptyMap, eq, scalarAt } from './php';

export type WidgetFieldRules = (data: ValueMapNode) => Rule;

const map = (rules: Record<string, Rule>): Rule => ({ type: XML.ARRAY, rules });
const required = { type: XML.STRING | XML.REQUIRED };

function widgetFieldValueRules(data: ValueMapNode, level: 52 | 70 | 80): Rule {
  const type = scalarAt(data, 'type');
  const is = (...pairs: [string, number][]): boolean =>
    pairs.some(([name, value]) => eq(type, name) || eq(type, value));

  if (is([N.HOST, V.HOST])) return map({ host: required });
  if (is([N.ITEM, V.ITEM], [N.ITEM_PROTOTYPE, V.ITEM_PROTOTYPE])) {
    return map({ host: required, key: required });
  }
  if (is([N.GRAPH, V.GRAPH], [N.GRAPH_PROTOTYPE, V.GRAPH_PROTOTYPE])) {
    return map({ host: required, name: required });
  }
  if (level >= 70) {
    if (
      is(
        ...(level >= 80 ? [[N.GROUP, V.GROUP] as [string, number]] : []),
        [N.MAP, V.MAP],
        [N.SERVICE, V.SERVICE],
        [N.SLA, V.SLA],
        [N.ACTION, V.ACTION],
        [N.MEDIA_TYPE, V.MEDIA_TYPE],
      )
    ) {
      return map({ name: required });
    }
    if (is([N.USER, V.USER])) return map({ username: required });
  }
  return { type: XML.STRING | XML.REQUIRED };
}

/** `getWidgetFieldValueExtendedRules@fd74ab68` версии 5.2–6.4 (без MAP…USER). */
export const getWidgetFieldValueExtendedRules52: WidgetFieldRules = (data) =>
  widgetFieldValueRules(data, 52);

/** `getWidgetFieldValueExtendedRules@bec0c34e` версии 7.0–7.4. */
export const getWidgetFieldValueExtendedRules70: WidgetFieldRules = (data) =>
  widgetFieldValueRules(data, 70);

/** `getWidgetFieldValueExtendedRules@242d0223` версии 8.0+ (добавлен тип GROUP). */
export const getWidgetFieldValueExtendedRules80: WidgetFieldRules = (data) =>
  widgetFieldValueRules(data, 80);

/**
 * `validateWidgetFieldValue($data, ?array $parent_data, string $path)` (C52) –
 * ex_validate `value`. Тело не менялось с 5.2, но вызывается метод переопределяемый
 * в потомках: строитель правил передаёт реестр конкретной версии.
 */
export function validateWidgetFieldValue(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
  builder: WidgetFieldRules,
): ValueNode {
  api.validate(builder(parent ?? emptyMap()), value, path);
  return value;
}
