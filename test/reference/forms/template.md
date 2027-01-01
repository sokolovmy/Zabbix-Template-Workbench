# Template — раскладки строк формы (F1/Y5)

Источник порядка и подписей: `ui/app/views/template.edit.php` и партиалы
`configuration.tags.tab.php`, `hostmacros.list.html.php`,
`configuration.valuemap.php` (коммит `zabbix.lock`). Эталон:
`test/reference/ui/template-Template.html`, `template-Tags.html`,
`template-Macros.html`, `template-Value_mapping.html` (Zabbix 8.2.0alpha1).
Данные: `src/core/forms/template.layout.ts`. Пути – относительные корня
объекта шаблона (PHP `template_name` – ключ `template`, PHP `visiblename` –
ключ `name`).

Обозначения видимости: `—` — видна всегда. Ширина: tiny/small → small,
medium → medium, standard → standard, big → full.

## Вкладка Template

| #   | id               | label           | path           | control  | width    | required | since | visibility |
| --- | ---------------- | --------------- | -------------- | -------- | -------- | -------- | ----- | ---------- |
| 1   | template_name    | Template name   | template       | text     | standard | yes      | 5.0   | —          |
| 2   | visible_name     | Visible name    | name           | text     | standard |          | 5.0   | —          |
| 3   | linked_templates | Templates       | templates      | table    | standard |          | 5.0   | —          |
| 4   | groups           | Template groups | groups         | table    | standard | yes      | 5.0   | —          |
| 5   | description      | Description     | description    | textarea | standard |          | 5.0   | —          |
| 6   | vendor_name      | Vendor          | vendor.name    | text     | standard |          | 6.4   | —          |
| 7   | vendor_version   | Vendor version  | vendor.version | text     | standard |          | 6.4   | —          |

Колонки linked_templates: Name (`name`); источник опций — `templates`.
Колонки groups: Name (`name`).
Строка «Vendor and version» есть в PHP-форме (при `$data['vendor']`), но поля
`vendor.name`/`vendor.version` в файле шаблона не редактируются — в раскладке
нет.

## Вкладка Tags

| #   | id   | label | path | control | width | required | since | visibility |
| --- | ---- | ----- | ---- | ------- | ----- | -------- | ----- | ---------- |
| 1   | tags | Tags  | tags | table   | full  |          | 5.0   | —          |

Колонки: Name (`tag`, обязательна), Value (`value`).

## Вкладка Macros

| #   | id     | label           | path   | control | width | required | since | visibility |
| --- | ------ | --------------- | ------ | ------- | ----- | -------- | ----- | ---------- |
| 1   | macros | Template macros | macros | table   | full  |          | 5.0   | —          |

Колонки: Macro (`macro`, обязательна), Type (`type`), Value (`value`),
Description (`description`). Строка «Inherited and template macros» — только
UI-фильтр (`show_inherited_template_macros`), в файле не экспортируется.
Контекст макроса (`macros.config.*`) в форме не показывается — это служебные
поля конфигурации макроса, в раскладке нет.

## Вкладка Value mapping

| #   | id        | label         | path      | control | width | required | since | visibility |
| --- | --------- | ------------- | --------- | ------- | ----- | -------- | ----- | ---------- |
| 1   | valuemaps | Value mapping | valuemaps | table   | full  |          | 5.0   | —          |

Колонки: Name (`name`, обязательна), Mappings (вложенная таблица: Type
(`type`), Value (`value`), New value (`newvalue`)).

## Исключённые строки (нет в файле шаблона)

- Vendor and version — только чтение в PHP-форме при `$data['vendor']`; поля
  `vendor.name`/`vendor.version` в файле шаблона не редактируются.
- Inherited and template tags (`show_inherited_tags`) — фильтр отображения
  списка тегов, в файле не экспортируется.
- Inherited and template macros (`show_inherited_template_macros`) — фильтр
  отображения списка макросов, в файле не экспортируется.
- Template tags (заголовок секции) — заголовок, не поле.
- Кнопки Update/Clone/Delete/Delete and clear — не часть данных формы (D1 их
  не показывает).

## Поля схемы без строки («Дополнительно»)

- `uuid` — служебный идентификатор, в форме не редактируется.
- `wizard_ready` — флаг мастера, в форме не показывается.
- `readme` — поле README, в форме шаблона нет.
- `vendor.name` — только чтение (строка «Vendor and version»).
- `vendor.version` — только чтение (строка «Vendor and version»).
- `items.*` — айтемы шаблона; редактируются на форме айтема (сессия F1 item).
- `discovery_rules.*` — правила обнаружения; форма discovery rule (сессия Y5).
- `httptests.*` — web-сценарии; форма httptest (не входит в Y5).
- `dashboards.*` — дашборды; в дереве и форме не показываются (AGENTS.md).
- `macros.config.*` — служебная конфигурация макроса (тип/regex/priority/
  options), в форме не показывается.
- `valuemaps.uuid` — служебный идентификатор value map.
