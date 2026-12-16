/**
 * H2: мок сценария предпросмотра `?scenario=code` – вычисляемый айтем:
 * формула в `params` (редактор формулы, подсветка на лексерах S1) и шаг
 * препроцессинга JAVASCRIPT (редактор кода в ячейке таблицы). Формула –
 * как в корпусе 8.x: internal-айтем с пустым хостом (`//zabbix[...]`) и
 * пользовательский макрос.
 */
import type { FormValue } from '../../../docs/contracts/view';

/** Значения по путям схемы (относительно корня айтема). */
export const itemMockCode: Record<string, FormValue> = {
  name: 'Queue utilization',
  type: 'CALCULATED',
  key: 'queue.util',
  value_type: 'FLOAT',
  units: '%',
  params: 'last(//zabbix[process,queue,avg]) * 100 + {$SCALE}',
  status: 'ENABLED',
  preprocessing: [
    {
      type: 'JAVASCRIPT',
      parameters: ['var queue = value;\nreturn queue;'],
    },
  ],
};
