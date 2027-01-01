# Zabbix Template Workbench

Расширение VS Code для шаблонов Zabbix 5.0–8.2 (YAML, XML, JSON): дерево объектов и форма
свойств, синхронизированные с текстом, проверка, дополнение, подсветка, переименование и
каскадное удаление. Что умеет расширение для пользователя – в
[README.marketplace.md](README.marketplace.md) (эта страница показывается в магазине).

## Разработка

Нужны Node.js 22.22+ и VS Code 1.85+.

    npm ci
    npm run build        # esbuild → dist/   (npm run watch – с пересборкой)
    npm run typecheck
    npm run package      # .vsix
    npm run clean        # dist, загруженный VS Code, .docker-tmp, .vsix
    npm run check:vsix   # упаковка и проверка состава пакета

Отладка – `F5` в VS Code.

## Устройство

| Каталог         | Что там                                                             |
| --------------- | ------------------------------------------------------------------- |
| `src/core`      | Разбор, правки, формы, ссылки, удаление. Не зависит от VS Code      |
| `src/contracts` | Типы на границах модулей                                            |
| `src/extension` | Интеграция с VS Code                                                |
| `src/webview`   | Форма свойств                                                       |
| `schemas`       | Схемы импорта по версиям, извлечённые из PHP Zabbix (`zabbix.lock`) |
| `metadata`      | Описания полей для подсказок                                        |
| `test`          | Тесты; `test/reference` – эталоны интерфейса и форм                 |
| `scripts`       | Сборка, извлечение схем, сверка с Zabbix                            |

## Схемы из исходников Zabbix

Схемы в `schemas/` извлекаются из PHP-кода импорта Zabbix (`CImportValidator` всех версий
5.0–8.2 есть в одном коммите). Этот коммит записан в `zabbix.lock`.

Нужны PHP 8.2+ с расширениями xml, mbstring и bcmath, Composer и клон Zabbix в `.zabbix`
(или `ZBX=<путь>`):

    git clone --no-checkout https://github.com/zabbix/zabbix.git .zabbix
    npm run schemas

`npm run schemas` сам переключает клон на коммит из `zabbix.lock` (изменённые файлы не
затирает). После первого переключения он попросит установить зависимости PHP:

    composer install --working-dir=.zabbix/ui

и после этого нужно повторить `npm run schemas`.

Чтобы обновить схемы до новой версии кода Zabbix: записать новый хеш в `zabbix.lock`,
выполнить `npm run schemas`, проверить `git diff schemas/` и прогнать тесты. Сверка с
валидатором Zabbix – `npm run oracle` (и `oracle:xml…`, `oracle:json…`).

## Тесты

| Команда                     | Что проверяет                                     | Что нужно   |
| --------------------------- | ------------------------------------------------- | ----------- |
| `npm run test:unit`         | ядро и форма                                      | –           |
| `npm run test:host`         | связка расширения с заглушкой VS Code             | –           |
| `npm run test:golden`       | эталоны «со всеми фичами» всех версий, XML и YAML | –           |
| `npm run test:compat`       | быстрая проверка на официальных шаблонах          | клон Zabbix |
| `npm run test:compat:cover` | все возможности, встречающиеся в шаблонах         | клон Zabbix |
| `npm run test:compat:full`  | все официальные шаблоны (часы)                    | клон Zabbix |
| `npm run test:integration`  | расширение в настоящем VS Code                    | дисплей     |

`test:golden` и `test:compat*` идут в несколько процессов: по числу ядер или `TEST_SHARDS=n`.

Клон Zabbix – в `.zabbix` (или `ZBX=<путь>`), ветки версий заданы в `zabbix-versions.json`:

    git clone --no-checkout https://git.zabbix.com/scm/zbx/zabbix.git .zabbix

(один клон годится и для тестов, и для схем: в полном репозитории есть все ветки).

Подробнее: [эталоны](test/golden/README.md), [совместимость](test/compat/README.md).

## Новая версия Zabbix

1. Добавить ветку в `zabbix-versions.json` и версию в `src/core/versions.ts`.
2. Обновить `zabbix.lock` и извлечь схемы: `npm run schemas`.
3. Сгенерировать эталон (`npm run golden:generate -- X.Y`) и пропустить его через
   настоящий Zabbix (`npm run golden:roundtrip`).
4. Прогнать `test:golden`, `test:compat:cover` и пересобрать набор: `npm run compat:select`.

## Лицензия

AGPL-3.0-only – см. `LICENSE`.
