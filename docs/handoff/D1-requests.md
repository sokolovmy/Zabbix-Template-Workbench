# D1: запросы к данным раскладок (F1)

Правило D1: `view.ts` и раскладки F1 не менять; если данных не хватает –
запрос сюда. Формат: <форма> – <что нужно> – <источник в Zabbix>.

## item / item-prototype

- Колонки `type` и `error_handler` таблицы `preprocessing` – добавить
  статические `options`. Сейчас select'ы карточек шагов пустые: рендерер
  берёт опции только из `TableColumn.options`/`opts.options`. Источники:
  `get_preprocessing_types()` (`ui/include/items.inc.php` – список типов
  шагов), опции error_handler –
  `ui/app/partials/item.edit.preprocessing.tab.php`: Discard value /
  Set value to / Set error to (константы `ZBX_PREPROC_FAIL_*`, строковые
  имена в файле: DISCARD_VALUE / CUSTOM_VALUE / CUSTOM_ERROR; ORIGINAL_ERROR
  – состояние чекбокса).

## discovery-rule

- Раскладка с вкладкой Overrides: строка `overrides` (control table),
  колонки Name/Stop processing + группы колонок с `TableColumn.columns`
  (условия `filter.conditions`: macro/operator/value; операции
  `operations`: объект/оператор/значение + поля действий). Механизм
  раскрывающихся карточек (строка-сводка + скрытая детализация с вложенными
  таблицами) в рендерере D1c уже реализован и покрыт тестами
  (`test/unit/forms-d1c.test.ts`); раскладке остаётся описать данные.
  Источники: `ui/app/views/popup.lldoverride.php`, JS `window.lldoverrides`
  (capture `docs/ui-reference/discovery-rule.html`).
- Колонки-чекбоксы таблиц (`overrides.stop`: STOP/NO_STOP;
  `operations.status`: ENABLED/DISABLED; `operations.discover`:
  DISCOVER/NO_DISCOVER) – `TableColumn` не содержит `checkedValue`/
  `uncheckedValue`, а `renderCellControl` не ветвится на `checkbox` (рисует
  text). Нужны либо эти поля в `TableColumn` + ветка checkbox в
  `renderCellControl`, либо соглашение о константах по умолчанию. Значения в
  `docs/forms/discovery-rule.md`.

## template / valuemap

- Раскладка value map: таблица соответствий на вкладке (Mappings) – строка
  `mappings` (control table), колонки Type (select: equals / is greater than
  or equals / is less than or equals / in range / regexp / default), Value,
  Mapped to. Источники: `ui/app/views/popup.valuemap.edit.php`
  (`mapping-row-tmpl`), `ui/app/partials/configuration.valuemap.php`.
  В Zabbix это диалог; D1c показывает таблицы встраиваемыми блоками,
  отдельного механизма не требуется.

## Замечание (не запрос)

- `TableColumn.optionSource` (опции ячеек таблиц) рендерер D1c пока не
  использует: ячейки берут `column.options`. Если F1 проставит optionSource
  ячейкам (например, telemetry-columns), потребуется соглашение о ключе
  опций для ячеек в `RenderOptions.options` – обсудить до раскладки.
