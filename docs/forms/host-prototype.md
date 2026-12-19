# Host prototype — раскладки строк формы (F1)

Источник порядка и подписей: `ui/app/views/host.prototype.edit.php` (коммит
`zabbix.lock`). Данные: `src/core/forms/host-prototype.layout.ts`. Эталон R0 для
host prototype не снимается (`docs/ui-reference/host-prototype-*.html`
отсутствуют) — проверка подписей как подпоследовательности R0 для этого вида
не выполняется (см. тест `forms-host-prototype.test.ts`).

Обозначения видимости: `custom_interfaces=YES` — значение поля
`custom_interfaces` (имя константы, `YES`/`NO`); `interfaces.type=SNMP`,
`interfaces.details.version`, `interfaces.details.securitylevel` — пути в
схеме; `—` — видна всегда. Ширина: tiny/small → small, medium → medium,
standard → standard, big → full.

## Вкладка Host

| #   | id                | Label            | path              | control  | width    | required | since | visibility            |
| --- | ----------------- | ---------------- | ----------------- | -------- | -------- | -------- | ----- | --------------------- |
| 1   | host              | Host name        | host              | text     | standard | yes      | 5.0   | —                     |
| 2   | name              | Visible name     | name              | text     | standard |          | 5.0   | —                     |
| 3   | templates         | Templates        | templates         | table    | full     |          | 5.0   | —                     |
| 4   | group_links       | Host groups      | group_links       | table    | standard | yes      | 5.0   | —                     |
| 5   | group_prototypes  | Group prototypes | group_prototypes  | table    | standard |          | 5.0   | —                     |
| 6   | custom_interfaces | Interfaces       | custom_interfaces | radio    | standard |          | 5.2   | —                     |
| 7   | interfaces        | Interfaces       | interfaces        | table    | full     |          | 5.2   | custom_interfaces=YES |
| 8   | status            | Create enabled   | status            | checkbox |          |          | 5.0   | —                     |
| 9   | discover          | Discover         | discover          | checkbox |          |          | 5.0   | —                     |

Колонки `templates`: Name (`name`, обязательна).

Колонки `group_links`: Name (`group.name`, обязательна).

Колонки `group_prototypes`: Name (`name`, обязательна).

Колонки `interfaces` (видна при `custom_interfaces=YES`): Default (`default`,
radio No/Yes), Type (`type`, select Agent/SNMP/IPMI/JMX), IP (`useip`, radio
IP/DNS), IP address (`ip`, видна при `useip=YES`), DNS name (`dns`, видна при
`useip≠YES`), Port (`port`), Details (`details`, вложенная таблица, видна при
`interfaces.type=SNMP`).

Колонки nested-таблицы `interfaces.details` (видна при
`interfaces.type=SNMP`): Version (`version`, select SNMPv1/2/3), Use bulk
requests (`bulk`, checkbox), Community (`community`, видна при version в
SNMPv1/SNMPv2), Max repetitions (`max_repetitions`, number, видна при version в
SNMPv2/SNMPv3), Retries (`retries`), Context name (`contextname`, видна при
version=SNMPv3), Security name (`securityname`, видна при version=SNMPv3),
Security level (`securitylevel`, select, видна при version=SNMPv3),
Authentication protocol (`authprotocol`, select, видна при version=SNMPv3 +
securitylevel в AUTHNOPRIV/AUTHPRIV), Authentication passphrase
(`authpassphrase`, видна при version=SNMPv3 + securitylevel в
AUTHNOPRIV/AUTHPRIV), Privacy protocol (`privprotocol`, select, видна при
version=SNMPv3 + securitylevel=AUTHPRIV), Privacy passphrase (`privpassphrase`,
видна при version=SNMPv3 + securitylevel=AUTHPRIV).

## Вкладка Tags

| #   | id   | Label | path | control | width | required | since | visibility |
| --- | ---- | ----- | ---- | ------- | ----- | -------- | ----- | ---------- |
| 1   | tags | Tags  | tags | table   | full  |          | 5.2   | —          |

Колонки: Name (`tag`, обязательна), Value (`value`).

## Вкладка Macros

| #   | id     | Label  | path   | control | width | required | since | visibility |
| --- | ------ | ------ | ------ | ------- | ----- | -------- | ----- | ---------- |
| 1   | macros | Macros | macros | table   | full  |          | 5.0   | —          |

Колонки: Macro (`macro`, обязательна), Type (`type`, select Text/Secret
text/Vault), Value (`value`), Description (`description`).

`show_inherited_macros` (radio «Host prototype macros» / «Inherited and host
prototype macros») — фильтр отображения списка макросов, в файле не
экспортируется и поля в схеме нет; строки в раскладке нет.

## Вкладка Inventory

| #   | id             | Label          | path           | control | width    | required | since | visibility |
| --- | -------------- | -------------- | -------------- | ------- | -------- | -------- | ----- | ---------- |
| 1   | inventory_mode | Inventory mode | inventory_mode | radio   | standard |          | 5.0   | —          |

Варианты: Disabled (`DISABLED`), Manual (`MANUAL`), Automatic (`AUTOMATIC`).

## Строки формы, которых нет в схеме (в раскладку не попадают)

- Discovered by, Parent discovery rules — runtime-ссылки (не поля данных).
- Monitored by (radio Server/Proxy/Proxy group) — readonly-поле родительского
  хоста (`parent_host.monitored_by`), в ветке схемы `host_prototype` поля нет.
- Proxy / Proxy group — readonly-мультиселект из `parent_host`, в ветке схемы
  `host_prototype` полей нет; показывается только при monitored_by = Proxy /
  Proxy group.
- Вкладка IPMI целиком (Authentication algorithm `ipmi_authtype`, Privilege
  level `ipmi_privilege`, Username `ipmi_username`, Password `ipmi_password`) —
  readonly-поля `parent_host`, показываются только когда
  `parent_host.status != HOST_STATUS_TEMPLATE`; в ветке схемы `host_prototype`
  этих полей нет.
- Вкладка Encryption целиком (Connections to host `tls_connect`, Connections
  from host `tls_in_none`/`tls_in_psk`/`tls_in_cert`, Change PSK, Issuer
  `tls_issuer`, Subject `tls_subject`) — readonly-поля `parent_host`
  (`tls_connect`/`tls_accept`/`tls_issuer`/`tls_subject`); в ветке схемы
  `host_prototype` этих полей нет. Вкладки IPMI и Encryption не входят в
  раскладку (иначе это были бы «invented paths» — пути вне ветки схемы).

## Поля схемы без строки («Дополнительно»)

- Нет: все листья ветки `host_prototype` схемы 8.2 покрыты строками раскладки
  (см. тест покрытия). `discover` есть и в форме (checkbox «Discover»), и в
  схеме — строка присутствует на вкладке Host.
