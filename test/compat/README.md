# Совместимость с Zabbix 5.0+

Шаблоны читаются из клона Zabbix в `.zabbix` (другой путь – `ZBX=<путь>`) (ветки `origin/release/X.Y`; 8.2 – коммит из `zabbix.lock`).

- `npm run test:compat` – быстрая проверка: 6 шаблонов на версию.
- `npm run test:compat:cover` – все возможности, встречающиеся в шаблонах (набор `quick.json`).
- `npm run compat:select` – заново подобрать `quick.json` по покрытию.
- `npm run test:compat:full` – все шаблоны всех версий (часы).
- `npm run test:compat -- -t "Zabbix 5.0 "` – одна версия.

Клонировать: `git clone --no-checkout https://git.zabbix.com/scm/zbx/zabbix.git .zabbix`
