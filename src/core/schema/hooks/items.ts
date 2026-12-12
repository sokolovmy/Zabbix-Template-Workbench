/**
 * Порт замыканий из схем: `strncmp($data['key'],'mqtt.get',8) != 0` (C64,
 * ветка MULTIPLE тега `delay`) и `array_key_exists('parent_discovery_rule',
 * $data)` (C74, `parent_discovery_rule`/`discover`; одна PHP-строка кода,
 * два хеша – переиспользуется).
 */
import type { ValueMapNode } from '../../../../docs/contracts/diagnostics';
import { hasKey, strAt } from './php';

/** `closure@4a826d1b`: ключ элемента данных не `mqtt.get…` (проверка 8 первых байт). */
export function notMqttGetKey(data: ValueMapNode): boolean {
  return !strAt(data, 'key').startsWith('mqtt.get');
}

/** `closure@46751fb4` и `closure@828256eb`: у правила есть `parent_discovery_rule`. */
export function hasParentDiscoveryRule(data: ValueMapNode): boolean {
  return hasKey(data, 'parent_discovery_rule');
}
