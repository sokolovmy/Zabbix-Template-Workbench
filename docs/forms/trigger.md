# Trigger — раскладки строк формы (F1, сессия trigger)

Источник порядка и подписей: `ui/app/views/trigger.edit.php`,
`ui/app/views/trigger.prototype.edit.php`, партиалы
`trigger.edit.trigger.tab.php`, `configuration.tags.tab.php`,
`trigger.edit.dependencies.tab.php` (коммит `zabbix.lock`).
Эталон R0: `docs/ui-reference/trigger-Trigger.html`,
`trigger-prototype-Trigger_prototype.html`, `trigger-Tags.html`,
`trigger-Dependencies.html` (Zabbix 8.2.0alpha1).
Данные: `src/core/forms/trigger.layout.ts`.

Обозначения видимости: `recovery_mode=...` / `correlation_mode=...` — значения
полей в файле (имена констант); `—` — видна всегда. Ширина: tiny/small →
small, medium → medium, standard → standard, big → full.

## Вкладка Trigger

| #   | id                  | Label                         | path                | control  | width    | required | since | visibility                        |
| --- | ------------------- | ----------------------------- | ------------------- | -------- | -------- | -------- | ----- | --------------------------------- |
| 1   | name                | Name                          | name                | text     | standard | yes      | 5.0   | —                                 |
| 2   | event_name          | Event name                    | event_name          | text     | standard |          | 5.2   | —                                 |
| 3   | opdata              | Operational data              | opdata              | text     | standard |          | 5.0   | —                                 |
| 4   | priority            | Severity                      | priority            | radio    | standard |          | 5.0   | —                                 |
| 5   | expression          | Expression                    | expression          | textarea | standard | yes      | 5.0   | —                                 |
| 6   | recovery_mode       | OK event generation           | recovery_mode       | select   | standard |          | 5.0   | —                                 |
| 7   | recovery_expression | Recovery expression           | recovery_expression | textarea | standard | yes      | 5.0   | recovery_mode=RECOVERY_EXPRESSION |
| 8   | type                | PROBLEM event generation mode | type                | select   | standard |          | 5.0   | —                                 |
| 9   | correlation_mode    | OK event closes               | correlation_mode    | select   | standard |          | 5.0   | —                                 |
| 10  | correlation_tag     | Tag for matching              | correlation_tag     | text     | standard | yes      | 5.0   | correlation_mode=TAG_VALUE        |
| 11  | manual_close        | Allow manual close            | manual_close        | checkbox |          |          | 5.0   | —                                 |
| 12  | url_name            | Menu entry name               | url_name            | text     | standard |          | 6.4   | —                                 |
| 13  | url                 | Menu entry URL                | url                 | text     | standard |          | 5.0   | —                                 |
| 14  | description         | Description                   | description         | textarea | standard |          | 5.0   | —                                 |
| 15  | status              | Enabled                       | status              | checkbox |          |          | 5.0   | —                                 |

## Вкладка Trigger prototype

| #   | id                  | Label                         | path                | control  | width    | required | since | visibility                        |
| --- | ------------------- | ----------------------------- | ------------------- | -------- | -------- | -------- | ----- | --------------------------------- |
| 1   | name                | Name                          | name                | text     | standard | yes      | 5.0   | —                                 |
| 2   | event_name          | Event name                    | event_name          | text     | standard |          | 5.2   | —                                 |
| 3   | opdata              | Operational data              | opdata              | text     | standard |          | 5.0   | —                                 |
| 4   | priority            | Severity                      | priority            | radio    | standard |          | 5.0   | —                                 |
| 5   | expression          | Expression                    | expression          | textarea | standard | yes      | 5.0   | —                                 |
| 6   | recovery_mode       | OK event generation           | recovery_mode       | select   | standard |          | 5.0   | —                                 |
| 7   | recovery_expression | Recovery expression           | recovery_expression | textarea | standard | yes      | 5.0   | recovery_mode=RECOVERY_EXPRESSION |
| 8   | type                | PROBLEM event generation mode | type                | select   | standard |          | 5.0   | —                                 |
| 9   | correlation_mode    | OK event closes               | correlation_mode    | select   | standard |          | 5.0   | —                                 |
| 10  | correlation_tag     | Tag for matching              | correlation_tag     | text     | standard | yes      | 5.0   | correlation_mode=TAG_VALUE        |
| 11  | manual_close        | Allow manual close            | manual_close        | checkbox |          |          | 5.0   | —                                 |
| 12  | url_name            | Menu entry name               | url_name            | text     | standard |          | 6.4   | —                                 |
| 13  | url                 | Menu entry URL                | url                 | text     | standard |          | 5.0   | —                                 |
| 14  | description         | Description                   | description         | textarea | standard |          | 5.0   | —                                 |
| 15  | status              | Create enabled                | status              | checkbox |          |          | 5.0   | —                                 |
| 16  | discover            | Discover                      | discover            | checkbox |          |          | 5.0   | —                                 |

## Вкладка Tags

| #   | id   | Label | path | control | width | required | since | visibility |
| --- | ---- | ----- | ---- | ------- | ----- | -------- | ----- | ---------- |
| 1   | tags | Tags  | tags | table   | full  |          | 5.4   | —          |

Колонки: Name (`tag`, обязательна), Value (`value`).

## Вкладка Dependencies

| #   | id           | Label        | path         | control | width | required | since | visibility |
| --- | ------------ | ------------ | ------------ | ------- | ----- | -------- | ----- | ---------- |
| 1   | dependencies | Dependencies | dependencies | table   | full  |          | 5.0   | —          |

Колонки: Name (`dependency.name`, обязательна), Expression
(`dependency.expression`, обязательна), Recovery expression
(`dependency.recovery_expression`).

## Исключённые строки (нет в файле шаблона)

- Parent triggers — только для триггеров, созданных из шаблона (runtime).
- Discovered by — только для обнаруженных триггеров/прототипов (runtime).
- Create enabled (`status`) у базового триггера — в файле всегда `status`;
  у прототипа это отдельная строка «Create enabled», в раскладке базового
  вида её нет.
- Кнопки Add/Update/Clone/Delete, Expression constructor, ссылки — не часть
  данных формы (D1 их не показывает).

## Поля схемы без строки («Дополнительно»)

- `dependencies.recovery_expression` — колонка таблицы Dependencies
  (см. выше), отдельной строкой формы не является.
- `tags.tag` / `tags.value` — колонки таблицы Tags, отдельной строкой формы
  не являются.
