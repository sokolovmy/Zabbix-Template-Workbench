/**
 * Раскладка формы Item prototype (карточка F1, сессия Y5): только данные.
 *
 * Порядок строк – ровно как в PHP-форме `ui/app/views/item.prototype.edit.php`
 * (партиалы `item.edit.item.tab.php`, `configuration.tags.tab.php`,
 * `item.edit.preprocessing.tab.php`, коммит `zabbix.lock`). Пути – в схеме
 * 8.2 (`schemas/8.2.json`, ветка hosts→discovery_rules→item_prototypes→item_prototype);
 * видимость – из `CItemData::fieldSwitchingConfiguration()` и условий `if` схемы.
 *
 * Форма прототипа айтема использует те же партиалы, что и форма айтема
 * (`src/core/forms/item.layout.ts`), поэтому строки переиспользуются из неё:
 * строка `inventory_link` убрана (у прототипа нет этого поля ни в форме —
 * партиалу передаётся `inventory_fields => []`, ни в ветке схемы), добавлена
 * строка `discover` (checkbox «Discover» в `item.edit.item.tab.php`, ветка
 * `source !== 'item'`). Подпись `status` у прототипа — «Create enabled».
 * `trigger_prototypes.*` — отдельная форма (EXCLUDED_SUBTREES в тесте).
 */
import type { FormLayout, FormRow } from '../../../docs/contracts/view';
import { itemTabRows, preprocessingTabRows, tagsTabRows } from './item.layout';

const discoverRow: FormRow = {
  id: 'discover',
  label: 'Discover',
  path: 'discover',
  control: 'checkbox',
  since: '5.0',
  checkedValue: 'DISCOVER',
  uncheckedValue: 'NO_DISCOVER',
  defaultValue: 'DISCOVER',
};

const itemPrototypeTabRows: FormRow[] = itemTabRows
  .filter((row) => row.id !== 'inventory_link')
  .map((row) => (row.id === 'status' ? { ...row, label: 'Create enabled' } : row))
  .concat([discoverRow]);

export const itemPrototypeLayout: FormLayout = {
  kind: 'item-prototype',
  tabs: [
    {
      id: 'item-prototype-tab',
      label: 'Item prototype',
      sections: [{ id: 'item-prototype', label: null, rows: itemPrototypeTabRows }],
    },
    {
      id: 'tags-tab',
      label: 'Tags',
      sections: [{ id: 'tags', label: null, rows: tagsTabRows }],
    },
    {
      id: 'processing-tab',
      label: 'Preprocessing',
      sections: [{ id: 'preprocessing', label: null, rows: preprocessingTabRows }],
    },
  ],
};
