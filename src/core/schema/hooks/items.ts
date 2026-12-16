/**
 * Порт замыканий из схем: `strncmp($data['key'],'mqtt.get',8) != 0` (C64,
 * ветка MULTIPLE тега `delay`) и `array_key_exists('parent_discovery_rule',
 * $data)` (C74, `parent_discovery_rule`/`discover`; одна PHP-строка кода,
 * два хеша – переиспользуется). Плюс хуки элементов C50/C52 (карточка V3):
 * `validateAuthType`/`getAuthTypeExtendedRules`, `validateMasterItem`,
 * `itemFilterImport`.
 */
import type {
  HookApi,
  Rule,
  ValueMapNode,
  ValueNode,
} from '../../../../docs/contracts/diagnostics';
import { XML } from '../../../../docs/contracts/diagnostics';
import { AUTH_NAME, AUTH_VALUE, ITEM_TYPE } from './constants';
import { emptyMap, eq, hasKey, scalarAt, strAt } from './php';

/** `closure@4a826d1b`: ключ элемента данных не `mqtt.get…` (проверка 8 первых байт). */
export function notMqttGetKey(data: ValueMapNode): boolean {
  return !strAt(data, 'key').startsWith('mqtt.get');
}

/** `closure@46751fb4` и `closure@828256eb`: у правила есть `parent_discovery_rule`. */
export function hasParentDiscoveryRule(data: ValueMapNode): boolean {
  return hasKey(data, 'parent_discovery_rule');
}

export type AuthTypeRules = (data: ValueMapNode) => Rule;

function authTypeRules(data: ValueMapNode, digest: boolean): Rule {
  if (hasKey(data, 'type')) {
    const type = scalarAt(data, 'type');
    if (eq(type, ITEM_TYPE.SSH) || eq(type, AUTH_NAME.SSH)) {
      return {
        type: XML.STRING,
        default: AUTH_VALUE.PASSWORD,
        in: {
          [AUTH_VALUE.PASSWORD]: AUTH_NAME.PASSWORD,
          [AUTH_VALUE.PUBLIC_KEY]: AUTH_NAME.PUBLIC_KEY,
        },
      };
    }
  }
  return {
    type: XML.STRING,
    default: AUTH_VALUE.NONE,
    in: {
      [AUTH_VALUE.NONE]: AUTH_NAME.NONE,
      [AUTH_VALUE.BASIC]: AUTH_NAME.BASIC,
      [AUTH_VALUE.NTLM]: AUTH_NAME.NTLM,
      [AUTH_VALUE.KERBEROS]: AUTH_NAME.KERBEROS,
      ...(digest ? { [AUTH_VALUE.DIGEST]: AUTH_NAME.DIGEST } : {}),
    },
  };
}

/** `getAuthTypeExtendedRules@49430f01` (C50) – ex_rules `authtype`. */
export const getAuthTypeExtendedRules50: AuthTypeRules = (data) => authTypeRules(data, false);

/** `getAuthTypeExtendedRules@93271566` (C52, добавлен DIGEST) – ex_rules `authtype`. */
export const getAuthTypeExtendedRules52: AuthTypeRules = (data) => authTypeRules(data, true);

/**
 * `validateAuthType@3feefadf` – ex_validate `authtype`. Тело не менялось с 5.0,
 * но вызывается метод переопределяемый в потомках: строитель правил передаёт
 * реестр конкретной версии (5.0 – без DIGEST).
 */
export function validateAuthType(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
  builder: AuthTypeRules,
): ValueNode {
  api.validate(builder(parent ?? emptyMap()), value, path);
  return value;
}

/**
 * `validateMasterItem@f48ae765` – ex_validate `master_item`: карта с `key`;
 * `key` обязателен, когда тип элемента DEPENDENT (число 18 – данные после
 * конвертации констант; в файле стоит имя, сравнение дословно как в PHP).
 */
export function validateMasterItem(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  const prefix = path.slice(path.lastIndexOf('/') + 1);
  const dependent = parent !== null && eq(scalarAt(parent, 'type'), ITEM_TYPE.DEPENDENT);
  api.validate(
    {
      type: XML.ARRAY | XML.REQUIRED,
      prefix,
      rules: { key: { type: XML.STRING | (dependent ? XML.REQUIRED : 0) } },
    },
    value,
    path,
  );
  return value;
}

/**
 * `itemFilterImport@7faef8bc` – import `filter` discovery_rule: без тега
 * `filter` данные заменяются дефолтной картой (evaltype – имя AND_OR).
 * Аргумент `value` – родительская карта (как `$data` в PHP).
 */
export function itemFilterImport(value: ValueNode): ValueNode {
  if (value.kind === 'map' && value.entries.has('filter')) {
    return value.entries.get('filter')!;
  }
  const entries = new Map<string, ValueNode>([
    ['conditions', { kind: 'scalar', value: '', range: null }],
    ['evaltype', { kind: 'scalar', value: AUTH_NAME.AND_OR, range: null }],
    ['formula', { kind: 'scalar', value: '', range: null }],
  ]);
  return { kind: 'map', range: null, entries, keys: [...entries.keys()] };
}
