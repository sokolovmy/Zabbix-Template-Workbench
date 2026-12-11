# DECISIONS.md

Расхождения инструкции с кодом Zabbix и решения по каркасу. Новое решение – новая запись.

## A0 (2026-12-11)

- **`engines.vscode: "^1.85.0"**, `@types/vscode`pinned`~1.85.0`. Все запланированные API доступны раньше: WebviewView (1.49), `viewsContainers.panel`(1.64), поиск в деревьях (1.70), неявная активация`onCommand`для contributed-команд (1.74), semantic tokens (1.44+). Хост 1.85 = Node 18, поэтому esbuild`target: node18`. Интеграционные тесты гоняются на 1.85.0 и stable.
- **Publisher `holse` – заглушка.** Подтвердить или заменить до R1 (`vsce package`).
- **Сборка только esbuild** (`format: cjs`, `external: ['vscode']`), `tsc` – только проверка типов (`noEmit`). Интеграционные тесты тоже бандлятся; `mocha` и `@vscode/test-electron` остаются external.
- **Файл ТЗ в `.prettierignore`**, чтобы Prettier не менял байты инструкции; туда же `schemas/` и `test/fixtures/` по тексту ТЗ.
- **Интеграционные тесты mocha**: файл сюиты подключается через `mocha.addFile()` и отдельный entry-point esbuild, а не `require()` внутри `run()`. Mocha объявляет `describe`/`it` только на `EVENT_FILE_PRE_REQUIRE` во время `loadFiles()`; прямой `require` даёт `ReferenceError: describe is not defined` (проверено на живом прогоне).
- **`tsconfig`: `module`/`moduleResolution: nodenext`.** Вариант `moduleResolution: node` (node10) устарел. Без `"type": "module"` в package.json файлы считаются CJS — совместимо с esbuild `format: cjs`; `esModuleInterop` при nodenext включён по умолчанию и убран из конфига.
- **Второй прогон использует установленный VS Code**, а не скачивает stable: `runTest.ts` ищет приложение (или берёт `VSCODE_EXECUTABLE_PATH`) и запускает через `vscodeExecutablePath`. Каждому прогону выдаётся временный профиль `--user-data-dir`/`--extensions-dir` в `.vscode-test/profiles/`: без него macOS передаёт запуск уже открытому instance и `--extensionTestsPath` не выполняется. Минимальная версия из engines по-прежнему один раз скачивается в `.vscode-test/` (закеширована).
- **`runTest.ts` снимает `ELECTRON_RUN_AS_NODE`**: если запускать из терминала VS Code (или агентской сессии Kilo), переменная наследуется и Electron стартует как Node без GUI. В песочнице агентской сессии прогон интеграции всё равно невозможен (Electron abort в `HIServices _RegisterApplication`), финальный запуск делает человек из обычного терминала.
- Расхождений фактов инструкции с кодом Zabbix на коммите `b5fc315` в A0 не выявлено (PHP-исходники в A0 не читались).

## A1 (2026-12-11)

- **Расхождений нет:** скрипты приложения работают на `b5fc315` дословно; все 11 классов `C<вер>ImportValidator` существуют; `getSchema()` совпадает для форматов `yaml`/`xml`/`json`.
- **`zabbix.lock` – одна строка: полный SHA** закоммиченного состояния `.zabbix/` (= `b5fc31547b18…`). Клон в `.zabbix/` (gitignore), путь переменной `ZBX`.
- **`dump.php` расширен по требованию карточки A1:** приложение functions.json не генерирует. Формат: объект `id → {id, version, file, lines, source}`, `version` – первая версия при обходе 5.0→8.2, ключи отсортированы (детерминированно).
- **`ZBX` нормализуется через `realpath`:** `RecursiveDirectoryIterator` отдаёт абсолютные пути, без нормализации в `functions.json` попадал бы путь машины разработчика.
- **`dump.php` сверяет клон с `zabbix.lock`:** HEAD `ZBX` обязан совпадать с записанным SHA, иначе выход 1 до генерации; неудачная запись схемы – исключение, а не молчаливый успех.
- **`npm run schemas`** = `ZBX="${ZBX:-.zabbix}" php scripts/php/dump.php` (POSIX sh; PHP нужен только для разработки, как в ТЗ).
