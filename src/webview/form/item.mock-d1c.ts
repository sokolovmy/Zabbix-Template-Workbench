/**
 * D1c: мок сценария предпросмотра – Dependent item с вложенными блоками
 * вместо диалогов: master item (multiselect с поиском), два шага
 * препроцессинга (первый без Custom on fail – блок свёрнут, второй с
 * CUSTOM_ERROR – блок раскрыт на месте).
 *
 * Данные – из реальных шаблонов корпуса (`test/fixtures/corpus/8.0/src/`):
 * айтем «Memory utilization» из «Linux by Zabbix agent» (DEPENDENT,
 * master_item `vm.memory.size[pavailable]`, шаг JAVASCRIPT) и шаг JSONPATH с
 * `error_handler: CUSTOM_ERROR` из «Zabbix server by Zabbix agent»; списки
 * ключей и value maps – из того же шаблона (agent.ping, net.if.get,
 * vm.memory.size[*], «Zabbix agent ping status», ifOperStatus,
 * «Linux::Interface protocol types»). Значения `error_handler` – имена
 * констант схемы 8.2 (ORIGINAL_ERROR/DISCARD_VALUE/CUSTOM_VALUE/CUSTOM_ERROR).
 */
import type { FormOption, FormValue } from '../../../docs/contracts/view';

/** Значения по путям схемы (относительно корня айтема). */
export const itemMockD1c: Record<string, FormValue> = {
  'name': 'Memory utilization',
  'type': 'DEPENDENT',
  'key': 'vm.memory.util',
  'value_type': 'FLOAT',
  'units': '%',
  'history': '31d',
  'trends': '365d',
  'description': 'The percentage of used memory is calculated as `100-pavailable`.',
  'status': 'ENABLED',
  'master_item.key': 'vm.memory.size[pavailable]',
  'tags': [{ tag: 'component', value: 'memory' }],
  'preprocessing': [
    {
      type: 'JAVASCRIPT',
      parameters: ['return (100-value);'],
    },
    {
      type: 'JSONPATH',
      parameters: ['$.data.connector_queue'],
      error_handler: 'CUSTOM_ERROR',
      error_handler_params:
        'No "connector" processes started. Please check "StartConnectors" parameter in the server configuration file.',
    },
  ],
};

/**
 * Опции для `optionSource`-строк сценария D1c: ключи айтемов и имена value
 * maps того же шаблона (в настоящем webview список приходит сообщением
 * `options-result`, контракт `view.ts`).
 */
export const itemMockD1cOptions: Record<string, FormOption[]> = {
  master_item: [
    { value: 'agent.ping', label: 'agent.ping' },
    { value: 'net.if.get', label: 'net.if.get' },
    { value: 'system.cpu.util[,idle]', label: 'system.cpu.util[,idle]' },
    { value: 'vm.memory.size[available]', label: 'vm.memory.size[available]' },
    { value: 'vm.memory.size[pavailable]', label: 'vm.memory.size[pavailable]' },
    { value: 'vm.memory.size[total]', label: 'vm.memory.size[total]' },
  ],
  valuemap: [
    { value: 'Zabbix agent ping status', label: 'Zabbix agent ping status' },
    { value: 'ifOperStatus', label: 'ifOperStatus' },
    { value: 'Linux::Interface protocol types', label: 'Linux::Interface protocol types' },
  ],
};
