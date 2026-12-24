# Discovery rule / Discovery prototype — раскладки строк формы (F1, сессия Y5)

Источник порядка и подписей: `ui/app/views/lldrule.edit.php` и партиалы
`lldrule.edit.lldrule.tab.php`, `item.edit.preprocessing.tab.php`,
`lldrule.edit.lldmacros.tab.php`, `lldrule.edit.filters.tab.php`; вкладка
Overrides построена инлайн в `lldrule.edit.php`, редактор операции –
`ui/app/views/popup.lldoperation.php` (коммит `zabbix.lock`). Эталон:
`docs/ui-reference/discovery-rule.html` (Zabbix 8.2.0alpha1, только для
базового вида). Данные: `src/core/forms/discovery-rule.layout.ts`.

Схема 8.2 не содержит отдельной ветки для прототипов обнаружения
(`discovery_prototypes` отсутствует; `src/core/model/model.ts:387` обрабатывает
это defensively). Раскладка `discovery-prototype` поэтому переиспользует те же
строки, что и `discovery-rule`; покрытие теста для прототипа идёт против той же
ветки `discovery_rule`. Первая вкладка называется «Discovery prototype».

Обозначения видимости: `type=...` — значение поля `type` в файле (имя
константы); `—` — видна всегда. Ширина: tiny/small → small, medium → medium,
standard → standard, big → full.

## Вкладка Discovery rule

| #   | id                 | Label                  | path                     | control  | width    | required | since | visibility |
| --- | ------------------ | ---------------------- | ------------------------ | -------- | -------- | -------- | ----- | ---------- |
| 1   | name               | Name                   | name                     | text     | standard | yes      | 5.0   | —          |
| 2   | type               | Type                   | type                     | select   | standard |          | 5.0   | —          |
| 3   | key                | Key                    | key                      | text     | standard | yes      | 5.0   | —          |
| 4   | url                | URL                    | url                      | text     | standard | yes      | 5.0   | cond       |
| 5   | query_fields       | Query fields           | query_fields             | table    | full     |          | 5.0   | cond       |
| 6   | parameters         | Parameters             | parameters               | table    | standard |          | 5.2   | cond       |
| 7   | script             | Script                 | params                   | code     | standard | yes      | 5.2   | cond       |
| 8   | browser_script     | Script                 | params                   | code     | standard | yes      | 7.0   | cond       |
| 9   | request_method     | Request type           | request_method           | select   | standard |          | 5.0   | cond       |
| 10  | post_type          | Request body type      | post_type                | radio    |          |          | 5.0   | cond       |
| 11  | posts              | Request body           | posts                    | textarea | standard |          | 5.0   | cond       |
| 12  | headers            | Headers                | headers                  | table    | full     |          | 5.0   | cond       |
| 13  | status_codes       | Required status codes  | status_codes             | text     | standard |          | 5.0   | cond       |
| 14  | follow_redirects   | Follow redirects       | follow_redirects         | checkbox |          |          | 5.0   | cond       |
| 15  | retrieve_mode      | Retrieve mode          | retrieve_mode            | radio    |          |          | 5.0   | cond       |
| 16  | output_format      | Convert to JSON        | output_format            | checkbox |          |          | 5.0   | cond       |
| 17  | http_proxy         | HTTP proxy             | http_proxy               | text     | standard |          | 5.0   | cond       |
| 18  | http_authtype      | HTTP authentication    | authtype                 | select   | standard |          | 5.0   | cond       |
| 19  | http_username      | User name              | username                 | text     | standard |          | 5.0   | cond       |
| 20  | http_password      | Password               | password                 | text     | standard |          | 5.0   | cond       |
| 21  | verify_peer        | SSL verify peer        | verify_peer              | checkbox |          |          | 5.0   | cond       |
| 22  | verify_host        | SSL verify host        | verify_host              | checkbox |          |          | 5.0   | cond       |
| 23  | ssl_cert_file      | SSL certificate file   | ssl_cert_file            | text     | standard |          | 5.0   | cond       |
| 24  | ssl_key_file       | SSL key file           | ssl_key_file             | text     | standard |          | 5.0   | cond       |
| 25  | ssl_key_password   | SSL key password       | ssl_key_password         | text     | standard |          | 5.0   | cond       |
| 26  | master_item        | Master item            | master_item.key          | select   | standard | yes      | 5.0   | cond       |
| 27  | snmp_oid           | SNMP OID               | snmp_oid                 | text     | standard | yes      | 5.0   | cond       |
| 28  | ipmi_sensor        | IPMI sensor            | ipmi_sensor              | text     | standard |          | 5.0   | cond       |
| 29  | authtype           | Authentication method  | authtype                 | select   | standard |          | 5.0   | cond       |
| 30  | jmx_endpoint       | JMX endpoint           | jmx_endpoint             | text     | standard | yes      | 5.0   | cond       |
| 31  | username           | User name              | username                 | text     | standard |          | 5.0   | cond       |
| 32  | publickey          | Public key file        | publickey                | text     | small    | yes      | 5.0   | cond       |
| 33  | privatekey         | Private key file       | privatekey               | text     | small    | yes      | 5.0   | cond       |
| 34  | passphrase         | Key passphrase         | password                 | text     | standard |          | 5.0   | cond       |
| 35  | password           | Password               | password                 | text     | standard |          | 5.0   | cond       |
| 36  | executed_script    | Executed script        | params                   | textarea | standard | yes      | 5.0   | cond       |
| 37  | sql_query          | SQL query              | params                   | textarea | standard | yes      | 5.0   | cond       |
| 38  | signal_type        | Category               | query.signal_type        | select   | standard |          | 8.0   | cond       |
| 39  | metric_points      | Metric points          | query.metric_point_type  | radio    |          |          | 8.0   | cond       |
| 40  | columns            | Columns                | query.columns            | table    | standard |          | 8.0   | cond       |
| 41  | aggregated_columns | Aggregated columns     | query.aggregated_columns | table    | standard | yes      | 8.0   | cond       |
| 42  | evaltype           | Type of calculation    | query.filter.evaltype    | select   | standard |          | 8.0   | cond       |
| 43  | query_formula      | (без подписи)          | query.filter.formula     | code     | standard |          | 8.0   | cond       |
| 44  | conditions         | Conditions             | query.filter.conditions  | table    | standard |          | 8.0   | cond       |
| 45  | delay              | Update interval        | delay                    | interval | small    | yes      | 5.0   | cond       |
| 46  | time_shift         | Time shift             | time_shift               | interval | small    | yes      | 8.0   | cond       |
| 47  | lookback_limit     | Lookback limit         | lookback_limit           | interval | small    | yes      | 8.0   | cond       |
| 48  | granularity        | Granularity            | granularity              | interval | small    | yes      | 8.0   | cond       |
| 49  | timeout            | Timeout                | timeout                  | text     | small    | yes      | 5.0   | cond       |
| 50  | lifetime           | Delete lost resources  | lifetime                 | interval | small    | yes      | 5.0   | —          |
| 51  | enabled_lifetime   | Disable lost resources | enabled_lifetime         | interval | small    | yes      | 5.0   | —          |
| 52  | allow_traps        | Enable trapping        | allow_traps              | checkbox |          |          | 5.0   | cond       |
| 53  | allowed_hosts      | Allowed hosts          | allowed_hosts            | text     | standard |          | 5.0   | cond       |
| 54  | description        | Description            | description              | textarea | standard |          | 5.0   | —          |
| 55  | status             | Enabled                | status                   | checkbox |          |          | 5.0   | —          |

Примечания к вкладке Discovery rule:

- `params` — один путь на четыре строки (script, browser_script,
  executed_script, sql_query): показывает строго одна по `type`.
- `authtype` — один путь на две строки (http_authtype, authtype); `username`,
  `password` — по две строки (http_username/username; http_password/
  passphrase/password). Показывающиеся строки не пересекаются.
- `master_item.key` — лист объекта `master_item`; выбор — выпадающий список с
  поиском (D1c), значение — ключ айтема.
- Timeout/History: в Zabbix это радиокнопки (Global/Override; Do not store) +
  поле значения. Радиокнопки — только UI-состояние (в файле нет).
- `evaltype` в Zabbix показывается только когда условий больше одного; в
  раскладке видимость только по `type`.
- Колонки query.columns: Name (`column`, select, источник
  `telemetry-columns`), Key name (`attribute_key`). Колонки
  query.aggregated_columns: Function (`function`), Column (`column`),
  Percentile (`parameters`, только для PERCENTILE), Alias (`alias`,
  обязательна). Колонки query.filter.conditions: Column (`column`), Key name
  (`attribute_key`), Operator (`operator`), Value (`value`, не для EXISTS).

## Вкладка Preprocessing

| #   | id            | Label               | path          | control | width | required | since | visibility |
| --- | ------------- | ------------------- | ------------- | ------- | ----- | -------- | ----- | ---------- |
| 1   | preprocessing | Preprocessing steps | preprocessing | table   | full  |          | 5.0   | —          |

Колонки preprocessing: Type (`type`), Parameters (`parameters`, зависят от
`type`), Custom on fail (`error_handler`), Custom on fail parameters
(`error_handler_params`). Строки «Type of information» в форме discovery
правила нет (PHP-партиал получает `value_types` только для айтемов).

## Вкладка LLD macros

| #   | id              | Label      | path            | control | width | required | since | visibility |
| --- | --------------- | ---------- | --------------- | ------- | ----- | -------- | ----- | ---------- |
| 1   | lld_macro_paths | LLD macros | lld_macro_paths | table   | full  |          | 5.0   | —          |

Колонки: LLD macro (`lld_macro`, обязательна), JSONPath (`path`).

## Вкладка Filters

| #   | id                 | Label               | path              | control | width    | required | since | visibility |
| --- | ------------------ | ------------------- | ----------------- | ------- | -------- | -------- | ----- | ---------- |
| 1   | filters_evaltype   | Type of calculation | filter.evaltype   | select  | standard |          | 5.0   | —          |
| 2   | filters_formula    | (без подписи)       | filter.formula    | code    | standard |          | 5.0   | —          |
| 3   | filters_conditions | Filters             | filter.conditions | table   | full     |          | 5.0   | —          |

Колонки conditions: Label (`formulaid`), Macro (`macro`, обязательна),
оператор (`operator`, заголовок в PHP пустой; select: MATCHES_REGEX
«matches», NOT_MATCHES_REGEX «does not match», EXISTS «exists», NOT_EXISTS
«does not exist»), Regular expression (`value`, обязательна).

## Вкладка Overrides

| #   | id        | Label     | path      | control | width | required | since | visibility |
| --- | --------- | --------- | --------- | ------- | ----- | -------- | ----- | ---------- |
| 1   | overrides | Overrides | overrides | table   | full  |          | 5.0   | —          |

Колонки: Name (`name`, обязательна), Stop processing (`stop`, чекбокс:
STOP/NO_STOP), Filter (`filter`: Type of calculation `evaltype` — select
And/Or/And/Or/Custom expression, Formula `formula` — code, Conditions
`conditions` — те же колонки, что во вкладке Filters), Operations
(`operations` — вложенная таблица, редактор `popup.lldoperation.php`):

| Колонка         | path              | control  | значения/условия                                                                                                                                                                     |
| --------------- | ----------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Object          | `operationobject` | select   | ITEM_PROTOTYPE «Item prototype», TRIGGER_PROTOTYPE «Trigger prototype», GRAPH_PROTOTYPE «Graph prototype», HOST_PROTOTYPE «Host prototype», LLD_RULE_PROTOTYPE «Discovery prototype» |
| Condition       | `operator`        | select   | EQUAL «equals», NOT_EQUAL «does not equal», LIKE «contains», NOT_LIKE «does not contain», REGEXP «matches», NOT_REGEXP «does not match»                                              |
| Value           | `value`           | text     |                                                                                                                                                                                      |
| Create enabled  | `status`          | checkbox | ENABLED/DISABLED; только ITEM/TRIGGER/HOST/LLD_RULE_PROTOTYPE                                                                                                                        |
| Discover        | `discover`        | checkbox | DISCOVER/NO_DISCOVER                                                                                                                                                                 |
| Update interval | `delay`           | interval | только ITEM/LLD_RULE_PROTOTYPE                                                                                                                                                       |
| History         | `history`         | text     | только ITEM_PROTOTYPE                                                                                                                                                                |
| Trends          | `trends`          | text     | только ITEM_PROTOTYPE                                                                                                                                                                |
| Severity        | `severity`        | select   | NOT_CLASSIFIED…DISASTER; только TRIGGER_PROTOTYPE                                                                                                                                    |
| Link templates  | `templates`       | table    | Name (`name`); только HOST_PROTOTYPE; источник опций `templates`                                                                                                                     |
| Tags            | `tags`            | table    | Name (`tag`), Value (`value`); ITEM/TRIGGER/HOST_PROTOTYPE                                                                                                                           |
| Host inventory  | `inventory_mode`  | select   | DISABLED «Disabled», MANUAL «Manual», AUTOMATIC «Automatic»; только HOST_PROTOTYPE                                                                                                   |

Чекбоксы ячеек (`stop`, `status`, `discover`): `TableColumn` пока не содержит
`checkedValue`/`uncheckedValue` — запрос в `docs/handoff/D1-requests.md`.

## Исключённые строки (нет в файле шаблона)

- Parent discovery rules — только для шаблонов (runtime).
- Discovered by — только для обнаруженных (discovered) правил.
- Host interface — селект формы (`interfaceid`); в файле не экспортируется —
  экспортер пишет вместо него `interface_ref`.
- Custom intervals (`delay_flex`) — нет ни в одной схеме экспорта 5.0–8.2.
- Кнопки Update/Clone/Test/Execute now/Delete — не часть данных формы (D1 их не
  показывают).

## Поля схемы без строки («Дополнительно»)

- `interface_ref` — ссылка на интерфейс хоста, пишет экспортер
  (CConfigurationExportBuilder); поле формы «Host interface» (`interfaceid`) в
  файл не экспортируется.
- `item_prototypes.*` — отдельная форма прототипов айтемов (сессия F1 item
  prototype).
- `trigger_prototypes.*` — отдельная форма прототипов триггеров.
- `host_prototypes.*` — отдельная форма прототипов хостов.
- `graph_prototypes.*` — графы-прототипы никогда не показываются
  (docs/AGENTS.md).
- `parent_discovery_rule.key` — контекст прототипа (runtime, не редактируется).
- `discover` — в базовой форме чекбокса нет (PHP: строка «Discover» только в
  `lldrule.edit.prototype.tab.php`); в схеме поле есть только при
  `parent_discovery_rule`. В раскладке `discovery-prototype` строка есть.
- `lifetime_type`, `enabled_lifetime_type` — пара «radio + текст» отображается
  одной строкой («Delete lost resources»/«Disable lost resources»); значение
  типа хранится в той же строке формы.
- `overrides.step` — легаси-поле БД `lld_override.step`; в форме
  (popup.lldoverride.php) не редактируется.
- `query.filter.conditions.formulaid` — служебная метка условия (A/B/C…),
  генерируется UI (как у айтемов).
- `units`, `history`, `value_type` — в ветке `discovery_rule` схемы 8.2 отсутствуют
  (это поля айтемов); в форме discovery правила не показываются.
- `query.columns`/`query.aggregated_columns`/`query.filter.conditions`/
  `overrides`/`preprocessing`/`filter.conditions` — контейнерные пути
  вложенных таблиц (покрываются колонками).

## Discovery prototype (не вкладка – отдельная раскладка)

Раскладка `discovery-prototype` идентична `discovery-rule`, кроме первой
вкладки: подпись «Discovery prototype» вместо «Discovery rule», у строки
`status` подпись «Create enabled» (PHP `lldrule.edit.prototype.tab.php`), и в
конце есть строка:

| #   | id       | Label    | path     | control  | width | required | since | visibility |
| --- | -------- | -------- | -------- | -------- | ----- | -------- | ----- | ---------- |
| 1   | discover | Discover | discover | checkbox |       |          | 7.4   | —          |

Значения чекбокса `discover`: DISCOVER/NO_DISCOVER. Отдельного эталона R0 для
прототипа нет — тест проверки подпоследовательности подписей для прототипа
пропускается.
