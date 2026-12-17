# AGENTS.md

## Цель

Расширение VS Code для шаблонов Zabbix 5.0–8.2 (YAML, XML, JSON): валидация, дополнение, дерево объектов и форма свойств, синхронизированные с текстом. Полное ТЗ: `docs/Инструкция агенту расширение VS Code для шаблонов Zabbix.md`.

## Правила

- Одна сессия выполняет одну подзадачу из `docs/tasks/`.
- Испольуй Playwright
- TypeScript `strict`, сборка в CommonJS через esbuild (`format: cjs`, `external: ['vscode']`).
- Лицензия AGPL-3.0. Никаких `extensionDependencies` и чужих языковых серверов; npm-библиотеки с совместимой лицензией разрешены.
- Источник истины по структуре – PHP-код Zabbix (коммит в `zabbix.lock`). Не придумывай поля по памяти. PHP нужен только при разработке.
- Работу прошлых подзадач считай верной, читай только контракты
- Текст документа – единственная модель данных; дерево и форма – его представления.
- Никогда не переписывай файл целиком: только затронутые строки, комментарии и форматирование сохраняются.
- Graphs, graph prototypes, dashboards и screens в дереве и форме не показываются; менять в них можно только сломанные переименованием ссылки.
- Расхождение инструкции с кодом Zabbix: прав код, запись в `docs/DECISIONS.md`.

## Структура проекта

```
scripts/php/     bootstrap.php, dump.php, oracle.php (только разработка)
schemas/         5.0.json ... 8.2.json (генерируются, коммитятся)
docs/contracts/  ast.ts, diagnostics.ts, model.ts, view.ts, edit.ts
docs/handoff/    <ID подзадачи>.md
docs/tasks/      карточки подзадач
src/core/        не зависит от vscode API (parse, schema, lang, semantic, model, edit, complete)
src/extension/   diagnostics, completion, hover, tree, подсветка, панель
src/webview/     форма свойств и её оформление
test/            unit, host, integration, fixtures
```

## Команды

- `npm run build` – esbuild в `dist/`; `npm run watch` – в режиме наблюдения.
- `npm run typecheck` – `tsc --noEmit`.
- `npm run test:unit` – vitest; `npm run test:host` – проводка без Electron (поддельный `vscode`); `npm run test:integration` – mocha в `@vscode/test-electron` (VS Code из engines и stable); `npm test` – все три.
- `npm run test:integration:docker` – интеграционные тесты в Linux-контейнере (Xvfb); на macOS Electron в песочнице не стартует. В песочнице агента: `DOCKER_CONFIG="$PWD/.docker-tmp"` и симлинки compose/buildx в `.docker-tmp/cli-plugins` – песочница блокирует запись в `~/.docker`, а плагины лежат там же.
- `npm run format` / `npm run format:check` – Prettier (обязателен в критериях готовности).
- `npm run package` – `.vsix` через vsce; `npm run check:vsix` – упаковка, проверка состава и smoke-require бандла.
- `npm run zabbix-updates [--issue]` – еженедельная проверка upstream Zabbix (CI-воркфлоу `Zabbix updates`).

## Workflow подзадачи

1. Читать: `AGENTS.md`, карточку из `docs/tasks/`, файлы из строки «Читать».
2. Контракты между этапами – только через `docs/contracts/`; следующая подзадача читает контракты, а не реализацию.
3. В конце – `docs/handoff/<ID>.md` ≤ 40 строк: сделано, публичные интерфейсы, команды проверки, известные проблемы.
4. Тесты выводят сводку и первые 10 падений (`--reporter` при необходимости).
5. Не помещается в одну сессию – дели подзадачу (V2a, V2b...) и обнови карточку.
