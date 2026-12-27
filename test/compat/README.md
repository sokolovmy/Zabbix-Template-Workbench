# Совместимость с Zabbix 5.0+

Шаблоны читаются из клона Zabbix в `.zabbix` (другой путь – `ZBX=<путь>`) (ветки – в `zabbix-versions.json`).

- `npm run test:compat` – быстрая проверка: 6 шаблонов на версию.
- `npm run test:compat:cover` – все возможности, встречающиеся в шаблонах (набор `quick.json`).
- `npm run compat:select` – заново подобрать `quick.json` по покрытию.
- `npm run test:compat:full` – все шаблоны всех версий (часы).
- `npm run test:compat -- -t "Zabbix 5.0 "` – одна версия.

Клонировать: `git clone --no-checkout https://git.zabbix.com/scm/zbx/zabbix.git .zabbix`

Новый релиз: когда Zabbix начнёт 8.4, добавить `"8.4": ["origin/release/8.4", "origin/master"]`
и убрать `origin/master` у 8.2.
