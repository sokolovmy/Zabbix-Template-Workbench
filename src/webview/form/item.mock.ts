/**
 * D1b: моки значений формы Item для предпросмотра и структурного теста.
 *
 * Данные – ровно как в эталоне `docs/ui-reference/item-*.html` (capture
 * Zabbix 8.2.0alpha1): айтем «Available memory», ключ
 * `vm.memory.size[available]`, тип Zabbix agent (ZABBIX_PASSIVE),
 * `value_type` UNSIGNED, тег component=memory, без preprocessing-шагов и без
 * выбранной value map. Структурный тест (`test/forms/structure.spec.ts`)
 * сравнивает отрендеренную форму с эталоном для этих же значений.
 */
import type { FormOption, FormValue } from '../../../docs/contracts/view';

/** Значения по путям схемы (относительно корня айтема). */
export const itemMock: Record<string, FormValue> = {
  name: 'Available memory',
  type: 'ZABBIX_PASSIVE',
  key: 'vm.memory.size[available]',
  value_type: 'UNSIGNED',
  units: 'B',
  delay: '1m',
  timeout: '3s',
  history: '31d',
  trends: '365d',
  // Value map в эталоне не выбрана (пустой multiselect) – ключа нет.
  inventory_link: 0,
  description:
    'The available memory:\n- in Linux = free + buffers + cache;\n- on other platforms calculation may vary.\n\nSee also Appendixes in Zabbix Documentation about parameters of the `vm.memory.size` item.',
  status: 'ENABLED',
  tags: [{ tag: 'component', value: 'memory' }],
  preprocessing: [],
};

/**
 * Разрешённые опции для `optionSource`-строк. Поля inventory – полный список
 * из эталона (z-select `inventory_link`); value maps – нет (в эталоне пусто).
 * В настоящем webview список приходит сообщением `options-result` (контракт
 * `view.ts`); здесь – мок для предпросмотра и теста.
 */
export const itemMockOptions: Record<string, FormOption[]> = {
  inventory_link: [
    { value: '0', label: '-None-' },
    { value: '1', label: 'Type' },
    { value: '2', label: 'Type (Full details)' },
    { value: '3', label: 'Name' },
    { value: '4', label: 'Alias' },
    { value: '5', label: 'OS' },
    { value: '6', label: 'OS (Full details)' },
    { value: '7', label: 'OS (Short)' },
    { value: '8', label: 'Serial number A' },
    { value: '9', label: 'Serial number B' },
    { value: '10', label: 'Tag' },
    { value: '11', label: 'Asset tag' },
    { value: '12', label: 'MAC address A' },
    { value: '13', label: 'MAC address B' },
    { value: '14', label: 'Hardware' },
    { value: '15', label: 'Hardware (Full details)' },
    { value: '16', label: 'Software' },
    { value: '17', label: 'Software (Full details)' },
    { value: '18', label: 'Software application A' },
    { value: '19', label: 'Software application B' },
    { value: '20', label: 'Software application C' },
    { value: '21', label: 'Software application D' },
    { value: '22', label: 'Software application E' },
    { value: '23', label: 'Contact' },
    { value: '24', label: 'Location' },
    { value: '25', label: 'Location latitude' },
    { value: '26', label: 'Location longitude' },
    { value: '27', label: 'Notes' },
    { value: '28', label: 'Chassis' },
    { value: '29', label: 'Model' },
    { value: '30', label: 'HW architecture' },
    { value: '31', label: 'Vendor' },
  ],
};
