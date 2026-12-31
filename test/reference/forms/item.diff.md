# Item – допустимые расхождения с эталоном (D1b, D1c)

Эталон: `test/reference/ui/item-Item.html`, `item-Tags.html`,
`item-Preprocessing.html` (Zabbix 8.2.0alpha1, айтем «Available memory»,
`vm.memory.size[available]`, Zabbix agent, Numeric (unsigned)). Данные
формы – моки `src/webview/form/item.mock.ts` (те же значения); сценарий D1c
(`?scenario=d1c`, `item.mock-d1c.ts`) – Dependent item «Memory utilization»
с master item и двумя шагами препроцессинга. Структурный тест:
`test/forms/structure.spec.ts`; константы расхождений –
`REFERENCE_ONLY` / `OUR_ONLY` / `TYPE_ALLOWS` в том же файле.

## Вкладка Item

Строки эталона, которых нет в нашей форме (`REFERENCE_ONLY`):

- **Parent items** – ссылка на родительский айтем/шаблон; в файле шаблона
  не экспортируется, в раскладке нет (`test/reference/forms/item.md`).
- **Host interface** – поле формы `interfaceid` в файл не экспортируется
  (экспортер пишет `interface_ref`; `test/reference/forms/item.md`).
- **Custom intervals** (`delay_flex`) – показаны: хранятся в строке `delay` после `;`, отдельного ключа в экспорте нет.

Расхождения типов контролов (`TYPE_ALLOWS`):

- **Timeout** – в Zabbix радиокнопки Global/Override (`custom_timeout`) +
  поле 75 px + ссылка Timeouts; у нас поле по раскладке (control text,
  width small).
- **History / Trends** – в Zabbix радиокнопки Do not store/Store up to +
  поле 75 px; у нас поле по раскладке (text, small). Радиокнопки – только
  UI-состояние, в файле нет (`test/reference/forms/item.md`).
- **Value mapping / Master item** (D1c) – в Zabbix multiselect с поиском;
  у нас multiselect с поиском (`.multiselect-control`): без токена
  выбранного значения (подпись выводится в поле поиска) и без кнопки
  Select (она открывает popup-диалог – запрещён правилом D1).

Визуальные расхождения (структурный тест не покрывает):

- **Latest data** – ссылка после Enabled (runtime, без подписи, не строка
  данных; D1: не показывается).
- **Name / Key** – в Zabbix `z-textarea-flexible` (однострочный textarea);
  у нас `input[type=text]` (нативные контролы, решение D1a).
- **Ширины**: Type/Value mapping/Inventory – в Zabbix select подобран по
  содержимому (164/—/215 px), у нас standard 453 px по раскладке;
  Timeout/History/Trends – в Zabbix 75 px, у нас small 150 px по раскладке.
- **Значок помощи** у «Type of information» – в Zabbix из документации
  (data-hintbox); раскладка не кодирует подсказки.
- **Ширина колонки подписей** по вкладкам (item 168 px, tags 100 px,
  preprocessing 139 px) – стилевые значения страницы предпросмотра
  (`item-preview.html`); рендерер их не задаёт (в webview посчитает хост).
- **Поля inventory** Name/OS в эталоне disabled; `FormOption` (`view.ts`)
  не несёт disabled – у нас все опции доступны.

## Вкладка Tags

- **Item tags / Inherited and item tags** (`show_inherited_tags`) – фильтр
  отображения списка, в файле не экспортируется (`test/reference/forms/item.md`); в
  эталоне радиокнопки над таблицей без подписи.
- **Значок перетаскивания** – в эталонной таблице тегов drag-ручки нет; у
  нас единая drag-колонка таблицы (примитив D1a; порядок значим для
  preprocessing-шагов).
- **Ячейки** – в Zabbix `z-textarea-flexible` (max-width 250/300 px); у нас
  `input[type=text]` шириной 100%.

## Вкладка Preprocessing

- **Preprocessing steps** (D1c) – у нас `ul.preprocessing-list` с карточками
  шагов (повторение `item.edit.preprocessing.tab.php`; порядок классов
  сверен структурным тестом с эталонным `<template
class="js-preprocessing-steps-tmpl">`). Расхождения:
  - select'ы «Type» и «Custom on fail» пустые – в раскладке F1 у колонок
    `type`/`error_handler` нет `options` (запрос в
    `docs/handoff/D1-requests.md`);
  - «Parameters» – одно текстовое поле (раскладка: одна колонка; в Zabbix –
    набор полей по типу шага из template-партиалов);
  - блок Custom on fail раскрывается CSS `:has()` по чекбоксу (в Zabbix –
    JS); состояние чекбокса выводится из `error_handler`
    (≠ ORIGINAL_ERROR/пусто);
  - шапка списка скрыта при 0 шагов и Add disabled – повторяет эталон;
    у 0 шагов Add в таблицах D1b был активен (снят расхождением).
- **Type of information** – в Zabbix скрыта при 0 шагов; раскладка не
  кодирует это условие (`visibleIf` – над полями, не над длиной таблицы) →
  у нас строка видна (в моке 0 шагов, как в эталоне; `OUR_ONLY`).
- **Test / Test all steps** – в Zabbix есть; D1: кнопки Test не показывать
  (в подвале списка только Add).
- **Значок помощи** у «Preprocessing steps» – раскладка не кодирует
  подсказки (как и у «Type of information»).
