# Item — раскладки строк формы (F1)

Источник порядка и подписей: `ui/app/views/item.edit.php` и партиалы
`item.edit.item.tab.php`, `configuration.tags.tab.php`,
`item.edit.preprocessing.tab.php` (коммит `zabbix.lock`). Эталон:
`docs/ui-reference/item-Item.html`, `item-Tags.html`, `item-Preprocessing.html`
(Zabbix 8.2.0alpha1). Данные: `src/core/forms/item.layout.ts`.

Обозначения видимости: `type=...` — значение поля `type` в файле (имя
константы); `vt=...` — `value_type`; `—` — видна всегда. Ширина: tiny/small →
small, medium → medium, standard → standard, big → full.

## Вкладка Item

| #   | id                 | Label                          | path                     | control  | width    | required | since | visibility                                                                                                           |
| --- | ------------------ | ------------------------------ | ------------------------ | -------- | -------- | -------- | ----- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | name               | Name                           | name                     | text     | standard | yes      | 5.0   | —                                                                                                                    |
| 2   | type               | Type                           | type                     | select   | standard |          | 5.0   | —                                                                                                                    |
| 3   | key                | Key                            | key                      | text     | standard | yes      | 5.0   | —                                                                                                                    |
| 4   | value_type         | Type of information            | value_type               | select   | standard |          | 5.0   | —                                                                                                                    |
| 5   | url                | URL                            | url                      | text     | standard | yes      | 5.0   | type=HTTP_AGENT                                                                                                      |
| 6   | query_fields       | Query fields                   | query_fields             | table    | full     |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 7   | parameters         | Parameters                     | parameters               | table    | standard |          | 5.2   | type in SCRIPT, BROWSER                                                                                              |
| 8   | script             | Script                         | params                   | code     | standard | yes      | 5.2   | type=SCRIPT                                                                                                          |
| 9   | browser_script     | Script                         | params                   | code     | standard | yes      | 7.0   | type=BROWSER                                                                                                         |
| 10  | request_method     | Request type                   | request_method           | select   | standard |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 11  | post_type          | Request body type              | post_type                | radio    |          |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 12  | posts              | Request body                   | posts                    | textarea | standard |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 13  | headers            | Headers                        | headers                  | table    | full     |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 14  | status_codes       | Required status codes          | status_codes             | text     | standard |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 15  | follow_redirects   | Follow redirects               | follow_redirects         | checkbox |          |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 16  | retrieve_mode      | Retrieve mode                  | retrieve_mode            | radio    |          |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 17  | output_format      | Convert to JSON                | output_format            | checkbox |          |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 18  | http_proxy         | HTTP proxy                     | http_proxy               | text     | standard |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 19  | http_authtype      | HTTP authentication            | authtype                 | select   | standard |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 20  | http_username      | User name                      | username                 | text     | standard |          | 5.0   | HTTP_AGENT + authtype в Basic/NTLM/Kerberos/Digest                                                                   |
| 21  | http_password      | Password                       | password                 | text     | standard |          | 5.0   | HTTP_AGENT + authtype в Basic/NTLM/Kerberos/Digest                                                                   |
| 22  | verify_peer        | SSL verify peer                | verify_peer              | checkbox |          |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 23  | verify_host        | SSL verify host                | verify_host              | checkbox |          |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 24  | ssl_cert_file      | SSL certificate file           | ssl_cert_file            | text     | standard |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 25  | ssl_key_file       | SSL key file                   | ssl_key_file             | text     | standard |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 26  | ssl_key_password   | SSL key password               | ssl_key_password         | text     | standard |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 27  | master_item        | Master item                    | master_item.key          | select   | standard | yes      | 5.0   | type=DEPENDENT                                                                                                       |
| 28  | snmp_oid           | SNMP OID                       | snmp_oid                 | text     | standard | yes      | 5.0   | type=SNMP_AGENT                                                                                                      |
| 29  | ipmi_sensor        | IPMI sensor                    | ipmi_sensor              | text     | standard |          | 5.0   | type=IPMI                                                                                                            |
| 30  | authtype           | Authentication method          | authtype                 | select   | standard |          | 5.0   | type=SSH                                                                                                             |
| 31  | jmx_endpoint       | JMX endpoint                   | jmx_endpoint             | text     | standard | yes      | 5.0   | type=JMX                                                                                                             |
| 32  | username           | User name                      | username                 | text     | standard |          | 5.0   | type in SIMPLE, ODBC, SSH, TELNET, JMX                                                                               |
| 33  | publickey          | Public key file                | publickey                | text     | small    | yes      | 5.0   | SSH + authtype=PUBLIC_KEY                                                                                            |
| 34  | privatekey         | Private key file               | privatekey               | text     | small    | yes      | 5.0   | SSH + authtype=PUBLIC_KEY                                                                                            |
| 35  | passphrase         | Key passphrase                 | password                 | text     | standard |          | 5.0   | SSH + authtype=PUBLIC_KEY                                                                                            |
| 36  | password           | Password                       | password                 | text     | standard |          | 5.0   | SIMPLE/ODBC/TELNET/JMX; SSH + authtype=PASSWORD                                                                      |
| 37  | executed_script    | Executed script                | params                   | textarea | standard | yes      | 5.0   | type in SSH, TELNET                                                                                                  |
| 38  | sql_query          | SQL query                      | params                   | textarea | standard | yes      | 5.0   | type=ODBC                                                                                                            |
| 39  | formula            | Formula                        | params                   | code     | standard | yes      | 5.0   | type=CALCULATED                                                                                                      |
| 40  | signal_type        | Category                       | query.signal_type        | select   | standard |          | 8.0   | type=TELEMETRY_QUERY                                                                                                 |
| 41  | metric_points      | Metric points                  | query.metric_point_type  | radio    |          |          | 8.0   | TELEMETRY_QUERY + query.signal_type=METRICS                                                                          |
| 42  | columns            | Columns                        | query.columns            | table    | standard |          | 8.0   | type=TELEMETRY_QUERY                                                                                                 |
| 43  | aggregated_columns | Aggregated columns             | query.aggregated_columns | table    | standard | yes      | 8.0   | type=TELEMETRY_QUERY                                                                                                 |
| 44  | evaltype           | Type of calculation            | query.filter.evaltype    | select   | standard |          | 8.0   | type=TELEMETRY_QUERY                                                                                                 |
| 45  | query_formula      | (без подписи)                  | query.filter.formula     | code     | standard |          | 8.0   | TELEMETRY_QUERY + query.filter.evaltype=FORMULA                                                                      |
| 46  | conditions         | Conditions                     | query.filter.conditions  | table    | standard |          | 8.0   | type=TELEMETRY_QUERY                                                                                                 |
| 47  | units              | Units                          | units                    | text     | standard |          | 5.0   | vt in UNSIGNED, FLOAT                                                                                                |
| 48  | delay              | Update interval                | delay                    | interval | small    | yes      | 5.0   | все типы, кроме TRAP, SNMP_TRAP, DEPENDENT                                                                           |
| 49  | time_shift         | Time shift                     | time_shift               | interval | small    | yes      | 8.0   | type=TELEMETRY_QUERY                                                                                                 |
| 50  | lookback_limit     | Lookback limit                 | lookback_limit           | interval | small    | yes      | 8.0   | type=TELEMETRY_QUERY                                                                                                 |
| 51  | granularity        | Granularity                    | granularity              | interval | small    | yes      | 8.0   | type=TELEMETRY_QUERY                                                                                                 |
| 52  | timeout            | Timeout                        | timeout                  | text     | small    | yes      | 5.0   | ZABBIX_PASSIVE/ACTIVE, SIMPLE, EXTERNAL, ODBC, SSH, TELNET, HTTP_AGENT, SNMP_AGENT, SCRIPT, BROWSER, TELEMETRY_QUERY |
| 53  | history            | History                        | history                  | text     | small    | yes      | 5.0   | —                                                                                                                    |
| 54  | trends             | Trends                         | trends                   | text     | small    | yes      | 5.0   | vt in UNSIGNED, FLOAT                                                                                                |
| 55  | logtimefmt         | Log time format                | logtimefmt               | text     | standard |          | 5.0   | vt=LOG                                                                                                               |
| 56  | valuemap           | Value mapping                  | valuemap.name            | select   | standard |          | 5.0   | vt in UNSIGNED, FLOAT, CHAR                                                                                          |
| 57  | allow_traps        | Enable trapping                | allow_traps              | checkbox |          |          | 5.0   | type=HTTP_AGENT                                                                                                      |
| 58  | allowed_hosts      | Allowed hosts                  | allowed_hosts            | text     | standard |          | 5.0   | TRAP; HTTP_AGENT + allow_traps=YES                                                                                   |
| 59  | inventory_link     | Populates host inventory field | inventory_link           | select   | standard |          | 5.0   | vt in UNSIGNED, FLOAT, CHAR, TEXT                                                                                    |
| 60  | description        | Description                    | description              | textarea | standard |          | 5.0   | —                                                                                                                    |
| 61  | status             | Enabled                        | status                   | checkbox |          |          | 5.0   | —                                                                                                                    |

Примечания к вкладке Item:

- `params` — один путь на пять строк (script, browser_script, executed_script,
  sql_query, formula): показывает строго одна по `type`.
- `authtype` — один путь на две строки (http_authtype, authtype); `username`,
  `password` — по три/две строки (http_username, username; http_password,
  passphrase, password). Показывающиеся строки не пересекаются.
- `passphrase` хранится в поле `password` (JS Zabbix синхронизирует
  passphrase и password при смене `authtype`).
- `master_item.key`, `valuemap.name` — листы объектов `master_item`/`valuemap`;
  выбор — выпадающий список с поиском (D1c), значение — ключ айтема / имя value map.
- Timeout/History/Trends: в Zabbix это радиокнопки (Global/Override; Do not
  store/Store up to) + поле значения. Радиокнопки — только UI-состояние
  (в файле нет), выводятся из значения: `history`/`trends` = `0` ⇔ «Do not
  store»; пустой `timeout`/отсутствие тега ⇔ «Global».
- Динамическая обязательность (в раскладке не закодирована): `username` —
  звёздочка для SSH/TELNET; `ipmi_sensor` — для IPMI при `key != ipmi.get`.
- Особые случаи по ключу (только UI Zabbix): `mqtt.get[...]` у Zabbix agent
  (active) скрывает Update interval и Custom intervals; `icmpping*`/`vmware.*`
  у Simple check и `walk[`/`get[` у SNMP agent влияют на Timeout.
- `evaltype` в Zabbix показывается только когда условий больше одного; в
  раскладке видимость только по `type` (условие по числу строк таблицы в
  `visibleIf` не выражается).
- Значения `value_type`: Binary — только для Dependent item, JSON — не для
  Calculated (фильтр опций UI, в раскладке не закодирован).

## Вкладка Tags

| #   | id   | Label | path | control | width | required | since | visibility |
| --- | ---- | ----- | ---- | ------- | ----- | -------- | ----- | ---------- |
| 1   | tags | Tags  | tags | table   | full  |          | 5.4   | —          |

Колонки: Name (`tag`, обязательна), Value (`value`).

## Вкладка Preprocessing

| #   | id                       | Label               | path          | control | width    | required | since | visibility |
| --- | ------------------------ | ------------------- | ------------- | ------- | -------- | -------- | ----- | ---------- |
| 1   | preprocessing            | Preprocessing steps | preprocessing | table   | full     |          | 5.0   | —          |
| 2   | preprocessing_value_type | Type of information | value_type    | select  | standard |          | 5.0   | —          |

Колонки preprocessing: Type (`type`), Parameters (`parameters`, зависят от
`type`), Custom on fail (`error_handler`), Custom on fail parameters
(`error_handler_params`). `preprocessing_value_type` — второй редактор того
же поля `value_type` (Zabbix синхронизирует два select); строки разных
вкладок, одновременно видна только одна. В Zabbix скрывается, когда нет
ни одного шага.

## Исключённые строки (нет в файле шаблона)

- Parent items, Discovered by — только для обнаруженных (discovered) айтемов.
- Host interface — селект формы (поле `interfaceid`); в файле айтема не
  экспортируется — экспортер пишет вместо него `interface_ref` (см. ниже).
- Custom intervals (`delay_flex`: Type/Interval/Period/Schedule) — нет ни в
  одной схеме экспорта 5.0–8.2 и ни в одном официальном шаблоне.
- Item tags / Inherited and item tags (`show_inherited_tags`) — фильтр
  отображения списка тегов, в файле не экспортируется.
- Latest data — ссылка (runtime).
- Кнопки Update/Clone/Test/Execute now/Clear history and trends/Delete —
  не часть данных формы (D1 их не показывает).

## Поля схемы без строки («Дополнительно»)

- `interface_ref` — ссылка на интерфейс хоста, пишет экспортер
  (CConfigurationExportBuilder); поле формы «Host interface» (`interfaceid`)
  в файл не экспортируется.
- `triggers` — триггеры айтема; редактируются на форме триггера (сессия F1 trigger).
- `query.filter.conditions.formulaid` — генерируется автоматически (A, B, C…).
