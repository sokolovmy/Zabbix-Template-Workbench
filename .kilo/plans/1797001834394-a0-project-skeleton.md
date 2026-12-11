# A0 — Каркас проекта (Zabbix Template Workbench)

## Контекст

Репозиторий пуст (коммитов нет), есть только `docs/Инструкция агенту расширение VS Code для шаблонов Zabbix.md` (ТЗ). Выполняется подзадача A0 из ТЗ. Node, npm, php доступны (homebrew, macOS arm64); PHP для A0 не нужен.

**Сделать по ТЗ:** `docs/AGENTS.md`, карточки в `docs/tasks/`, TypeScript-проект, `LICENSE` (AGPL-3.0), Prettier (`.prettierrc`, `.prettierignore`, скрипты `format`, `format:check`), команду в расширении, один unit- и один интеграционный тест.

**Готово, когда:** расширение запускается в минимальной версии VS Code из `engines` и в текущей stable; `npm run format:check` проходит.

## Принятые решения

1. **`engines.vscode: "^1.85.0"`**, `@types/vscode` pinned `~1.85.0`. Обоснование: все запланированные API доступны задолго до 1.85 — WebviewView (1.49), `viewsContainers.panel` (1.64), поиск в деревьях `list.find` (1.70), неявная активация `onCommand` для contributed-команд (1.74), semantic tokens (1.44+). Хост 1.85 — Node 18 → esbuild `target: node18`. Интеграционный тест гоняется на 1.85.0 и stable.
2. **Идентификатор расширения:** name `zabbix-template-workbench`, publisher — заглушка `holse` (заменить перед выпуском R1). Команда A0: `zabbix-template-workbench.hello`, заголовок «Zabbix Template Workbench: Hello», показывает `showInformationMessage`. Реальные команды добавит E1.
3. **Сборка только esbuild** (`format: cjs`, `platform: node`, `external: ['vscode']`), выход `dist/`. `tsc` — только проверка типов (`noEmit`). Интеграционные тесты тоже бандлятся esbuild; `mocha` и `@vscode/test-electron` — external (резолвятся из `node_modules` при запуске).
4. **Тесты:** unit — vitest (`test/unit/`), интеграция — mocha внутри `@vscode/test-electron`. `runTests` вызывается дважды: версия из `engines` (парсить `^1.85.0` → `1.85.0` из package.json) и `'stable'`; `launchArgs: [путь_к_папке_workspace, '--disable-extensions']` (путь первым аргументом — VS Code откроет эту папку).
5. **Лицензия:** `AGPL-3.0-only` в package.json, полный текст AGPL-3.0 в `LICENSE` (взять с https://www.gnu.org/licenses/agpl-3.0.txt). Копирайт Zabbix SIA в генерируемых схемах — задача A1.
6. **Prettier:** `.prettierrc` `{ "singleQuote": true, "printWidth": 100 }`. `.prettierignore`: `node_modules`, `dist`, `.vscode-test`, `coverage`, `schemas`, `test/fixtures`, `.kilo`, `package-lock.json`, файл ТЗ в `docs/` (чтобы не менять байты инструкции).
7. Runtime-зависимостей в A0 нет (`yaml`, `jsonc-parser`, `saxes`, CodeMirror добавят поздние подзадачи). devDeps: `typescript`, `esbuild`, `prettier`, `vitest`, `mocha`, `@types/mocha`, `@types/node@^18`, `@types/vscode@~1.85.0`, `@vscode/test-electron`.

## Файлы (порядок реализации)

1. **`package.json`** — name/displayName/description/version `0.0.1`/publisher/license/engines/categories `["Programming Languages"]`/`main: "./dist/extension.js"`/`activationEvents: []`/`contributes.commands` (hello)/scripts/devDependencies. Скрипты:
   - `build`: `node scripts/build.js`; `watch`: `node scripts/build.js --watch`
   - `typecheck`: `tsc`
   - `test:unit`: `vitest run`; `test:integration`: `npm run build && node dist/test/runTest.js`; `test`: оба
   - `format`: `prettier --write .`; `format:check`: `prettier --check .`
   - (`schemas`, `oracle` появятся в A1/A2 — сейчас не добавлять.)
2. **`LICENSE`** — полный текст AGPL-3.0.
3. **`tsconfig.json`** — `strict`, `target/lib ES2022`, `module commonjs`, `moduleResolution node`, `noEmit`, `esModuleInterop`, `skipLibCheck`, `types: ["node", "mocha"]`, `include: ["src", "test"]`.
4. **`vitest.config.ts`** — `test.include: ['test/unit/**/*.test.ts']`. Обязательно: иначе vitest подхватит mocha-тесты из `test/integration` и упадёт.
5. **`scripts/build.js`** — esbuild, два конфига:
   - extension: `entryPoints: ['src/extension/extension.ts']`, `outfile: 'dist/extension.js'`, `external: ['vscode']`; при `--watch` — `context.watch()`;
   - tests: `entryPoints: ['test/integration/runTest.ts', 'test/integration/suite/index.ts']`, `outdir: 'dist/test'`, `external: ['vscode', 'mocha', '@vscode/test-electron']`.
   - Общие: `bundle`, `platform: 'node'`, `target: 'node18'`, `format: 'cjs'`, `sourcemap`.
6. **`src/extension/extension.ts`** — `activate`: регистрация команды hello через `commands.registerCommand` (в `subscriptions`), `showInformationMessage`; `deactivate` пустой. Весь код ядра — без импорта `vscode`.
7. **`src/core/versions.ts`** — `SUPPORTED_VERSIONS = ['5.0','5.2','5.4','6.0','6.2','6.4','7.0','7.2','7.4','8.0','8.2'] as const`, тип `ZabbixVersion`, `isSupportedVersion(v: string)`. Реальная цель для unit-теста и задел для A1.
8. **`test/unit/versions.test.ts`** — vitest (явные импорты `describe/it/expect`): 11 версий, порядок, `isSupportedVersion` true/false.
9. **`test/integration/runTest.ts`** — читает `engines.vscode` из package.json, последовательно `runTests` для минимальной версии и `'stable'`; `extensionDevelopmentPath` — корень репозитория, `extensionTestsPath` — `dist/test/suite/index.js`; при ошибке `process.exit(1)`.
10. **`test/integration/suite/index.ts`** — `new Mocha({ ui: 'bdd', color: true })`, затем **`require('./extension.test')` внутри `run()` после создания Mocha** (globals `describe/it` инжектятся конструктором; статический import наверху модуля упадёт), `mocha.run(failures => …)` → Promise. Новые интеграционные тесты подключаются ещё одним require.
11. **`test/integration/suite/extension.test.ts`** — mocha: расширение `<publisher>.<name>` найдено, `activate()` → `isActive`, `executeCommand('zabbix-template-workbench.hello')` выполняется без ошибки.
12. **`test/fixtures/workspace/.gitkeep`** — пустая папка, которую открывает интеграционный VS Code.
13. **`.prettierrc`, `.prettierignore`, `.gitignore`** (`node_modules/`, `dist/`, `.vscode-test/`, `coverage/`, `*.vsix`, `.DS_Store`).
14. **`.vscode/launch.json` + `.vscode/tasks.json`** — «Run Extension» (preLaunchTask — npm build) и «Integration Tests» для F5.
15. **`docs/AGENTS.md`** — ≤ 1 страницы: цель и правила (одна сессия = одна подзадача; TS strict + CJS через esbuild; AGPL-3.0; без `extensionDependencies`; источник истины — PHP-код Zabbix; текст документа — единственная модель; только минимальные правки; graphs/dashboards/screens не показываются; расхождения с ТЗ → `docs/DECISIONS.md`), структура проекта из ТЗ, команды сборки/тестов, workflow (карточки `docs/tasks/`, контракты `docs/contracts/`, handoff ≤ 40 строк, тесты — сводка + первые 10 падений, Prettier обязателен).
16. **`docs/tasks/*.md`** — 24 карточки: A0 A1 A2 P1 V1 V2 E1 E2 T1 F1 D1 W1 F2 S1 S2 F3 F4 H1 H2 P2 P3 V3 W2 R1. Шаблон: этап (M1–M5), зависимости, разделы «Читать / Сделать / Готово, когда» — дословно из ТЗ. Отметить: D1 ∥ W1 после F1; V2 можно делить на V2a/V2b; версии 5.0–5.4, 6.2, 6.4, 7.2 без тестов на реальных шаблонах.
17. **`docs/DECISIONS.md`** — решения A0 (engines 1.85 + обоснование, publisher-заглушка, esbuild-only сборка, игнор файла ТЗ в Prettier). Расхождений с кодом Zabbix пока нет.
18. **`docs/handoff/A0.md`** — ≤ 40 строк: что сделано, публичные интерфейсы (ID команды, `core/versions`), команды проверки, известные проблемы (publisher-заглушка, hello — заглушка до E1).

## Проверка (критерии готовности)

1. `npm install`
2. `npm run format:check` — проходит (включая русскоязычные docs).
3. `npm run typecheck` — без ошибок.
4. `npm run test:unit` — проходит.
5. `npm run test:integration` — скачивает VS Code 1.85.0 и stable, оба прогона зелёные, без сторонних расширений.
6. Опционально вручную: F5 → команда Hello в палитре показывает сообщение.

## Риски и подводные камни

- Первый `test:integration` качает два дистрибутива VS Code (~300 МБ), кэш в `.vscode-test/` (в gitignore). Для 1.85 есть darwin-arm64 сборки.
- vitest без ограниченного `include` подхватит integration-тесты — см. п. 4.
- mocha-globals: подключать тест-файлы после `new Mocha` — см. п. 10.
- `@types/vscode` не выше engines (иначе будущий `vsce package` в R1 откажет).
- `dist/test` не должен попасть в `.vsix` — `.vscodeignore` добавляется в R1.
- Коммиты не делать без явной просьбы пользователя (в репозитории пока нет коммитов).

## Открытые вопросы (не блокируют)

- Publisher `holse` — заглушка; подтвердить/заменить до R1.

## Исполнение

План составлен в режиме планирования. Реализацию (создание файлов, `npm install`, запуск тестов) выполняет агент с правом записи — переключиться на него после утверждения плана.
