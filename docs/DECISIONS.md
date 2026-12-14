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

## A2 (2026-12-11)

- **`templates/media/` из корпуса исключён** (прямое требование карточки A2).
  Первый прогон содержал `media_telegram` – убран.
- **Корпус сокращён вдвое по решению пользователя: 4 шаблона на версию** (лимит карточки
  ≤10). Набор: общие `os/linux`, `net/generic_snmp`, `app/zabbix_server` + уникальный
  `module/linux` (6.0) / `app/docker` (7.0+). Итого 100 фикстур: 20 оригиналов + 80 мутантов.
- **Ключи версий в `fixtures.js` – строки в кавычках:** обход идёт по `Object.entries(REFS)`,
  а `{7.0: …}` в JS – числовой ключ `"7"`, молча ломая выборку. В `.prettierrc` добавлен
  `quoteProps: "consistent"`: в объектах с обязательными кавычками (`'6.0'`) кавычки
  ставятся всем ключам, поэтому `'7.4'`/`'8.2'` не «съедаются» форматтером.
  Отсутствующий ключ `SOURCES[ver]` теперь даёт явное падение, а не укороченный корпус.
- **Расхождений инструкции с кодом Zabbix не выявлено:** приложение (`oracle.php`,
  однофайловый режим) работает на `b5fc315` дословно; все 4 класса мутаций дают
  ровно ожидаемую ошибку валидатора (проверено на 80 мутантах корпуса).
- **Коммиты релизных веток заморожены литералами SHA в `scripts/fixtures.js`**
  (6.0/7.0/7.4/8.0), 8.2 обязан совпадать с `zabbix.lock` – иначе скрипт падает до
  генерации. Повторный запуск не дрейфует вместе с ветками upstream.
- **Эталон считается одним валидатором (HEAD клона = 8.2) для всех версий корпуса:**
  импортёр 8.2 обратно совместим с YAML-шаблонами 6.0–8.2 (все 20 оригиналов проходят);
  отдельные клоны под каждую версию не заводим.
- **Мутации текст-якорные, одна ошибка на файл;** если ни один якорь цепочки
  (`priority/manual_close/value_type/status/type`, `date/uuid/timeout/name`) не найден,
  `fixtures.js` падает с ошибкой, а не пишет незаметно битую фикстуру. Класс ошибки
  мутанта контролируется эталоном, не угадывается.

## P1 (2026-12-12)

- **Расхождений нет:** формулировка карточки («эталон отклоняет `description: 5`,
  `true`, `null`, даты без кавычек») подтверждена Symfony YAML v5.1.3 из vendor
  на коммите `b5fc315`: они парсятся в int/bool/null/int (epoch `strtotime`),
  не в строку; «не failsafe» воспроизведён. Заметим: `yes/on/off` в 5.1 – строки
  (не bool), валидные даты → int, невалидные (`2026-12-32`) → `false`.
- **AST несёт значения уже как выводит `CYamlImportReader::read()`** (trimEmptyLine
  применён к значениям при построении дерева; ключи не тримсятся – как `foreach
as &$value` в PHP). Повторного парсинга скаляров потребитель не делает.
- **`ScalarValue` не различает int/float** (в JS это один `number`): золотые
  эталоны (`*.parsed.json`, `yaml-probe.json`) унаривают i/d в число; для
  валидатора Zabbix оба не-строки, различие в схемах несущественно.
- **Большие int64 (>2^53)** проходят через double с обеих сторон сравнения (PHP
  json → JSON.parse и парсер → Number) – совпадают, но точность не бит-в-бит
  с PHP; int64-переполнение (`12345678901234567890`)Symfony оставляет строкой –
  воспроизведено через BigInt.
- **Парсер не бросает исключения** (требование карточки про частичное дерево):
  где Symfony делает fatal, пишется `AstParseError` и разбор продолжается;
  синтаксис/типы на валидном тексте идентичны PHP (проверено 100 фикстурами и
  140 probe-кейсами, `npm run oracle:yaml`, `npm run oracle:probe`).
- **Не реализованы (пишутся в `errors`):** merge-ключ `<<`, алиасы на коллекции,
  произвольные `!теги` – в экспорте Zabbix отсутствуют.

## V1 (2026-12-12)

- **Карточка «собирать все ошибки, не мутировать данные» расходится с PHP:**
  `doValidateRecursive` бросает первое исключение и правит `$data` по ссылке
  (`preprocessor`/`import`/`ex_validate`, `''`→`[]`, подстановка дефолта,
  перестановка `extra` в конец). Прав код-эталон по поведению, но перенос
  карточки сознательный: движок копит `Diagnostic` (первый по обходу совпадает
  с PHP-исключением – корпус 100/100), изменения живут во внутренних копиях.
- **`in` = «число → имя» – не расхождение, карточка верна:** `validateConstant`
  и `if.in` сравнивают с `array_values` (имена), числовой ключ нужен только для
  `array_key_exists($default, $if['in'])` и подстановки `$in[$default]`.
- **`ex_rules`, `flags`, `export_default`, `export_always` в движок не входят:**
  их читает `CConstantImportConverter`/`CImportDataNormalizer`, не
  `CImportValidatorGeneral` (проверено на b5fc315).
- **Списки YAML/JSON (`ValueListNode`) – это map с ключами 0…n-1:** `ctype_digit`
  в strict проходит по построению, отдельной ветки формата в движке нет.
- **Неизвестный хук не делает данные ошибочными:** `unknown-hook` и
  `incorrect-multiple-rule` – severity `info`, `error` – только формулировки
  валидатора Zabbix.

## V2 (2026-12-12)

- **`schema/hooks/` из карточки = `src/core/schema/hooks/`** (структура AGENTS:
  `schema` – часть `src/core`); верхнеуровневый `schema/` не заводим, `schemas/`
  – генерируемые артефакты.
- **Контракту V1 добавлен `HookApi`** (5-й аргумент `call`/`predicate`): хукам
  нужны `doValidate` и «throw» наружу – иначе `validateMapElements` и
  `validateGraphItems` не портируемы. Старые 4-аргументные реализации реестра
  остаются присваиваемыми (проверено тестами V1).
- **Результат `preprocessor`/`ex_validate` заменяет узел и пишется родителю**
  (как `&$data` в PHP) – только во внутренних копиях прохода; вход по-прежнему
  не мутируется.
- **`eq()` отсутствующий ключ не приравнивает к 0** (в PHP 8 `null == 0` – true):
  путь достижим лишь на файлах, где PHP уже упал на более ранней ошибке
  (коллектор вместо throw). Первый вердиктный diagnostic и путь не меняются.
- **Расхождений карточки с кодом нет:** «18 уникальных на `b5fc315`» подтверждено
  обходом `$fn` схем 7.0–8.2; `ex_rules`-хуки (`get*ExtendedRules`) портированы
  и зарегистрированы, но валидатор их не вызывает (решение V1, см. выше).

## E2 (2026-12-12)

- **Расхождений карточки с кодом нет:** навигация по схеме с учётом
  `if`-условий MULTIPLE реализована через `resolveMultiple()` – порт логики
  `getResultRule`/`multipleRuleMatched` из движка V1.
- **Hook-предикаты (`if.$fn`) для дополнения считаются выполненными:**
  нельзя вызвать хук без движка (нет `ValidateContext`), лучше показать
  лишний ключ, чем скрыть валидный. Это сознательное упрощение, не
  расхождение с PHP.
- **`metadata/fields.json` – новый артефакт:** карточка E2 требует hover из
  этого файла, но он не существовал. Создан с метаданными основных полей
  (описание, тип, обязательность, константы, ссылки на документацию).
  Не генерируется, коммитится как часть расширения.

## T1 (2026-12-12)

- **Расхождений карточки с кодом нет:** структура дерева, привязка корневых
  триггеров и глобальные Value maps (5.0/5.2) совпадают с «Решениями по
  редактору» и схемами (`value_maps` есть только в 5.0/5.2, `valuemaps` – с 5.4).
- **`detectVersion`/`isZabbixExport` перенесены в `src/core/versions.ts`:**
  модель (core) не должна зависеть от extension; extension реэкспортирует
  обе функции, старые импорты (`hover`, `completion`, `quickfix`, тесты)
  не сломаны. Это переслойка, не расхождение с PHP.
- **ID без UUID = `тип:шаблон:ключ`:** в 5.0/5.2 у объектов нет поля `uuid`
  (в схемах нет `uuid`), поэтому стабильный ID строится из типа, ID шаблона
  и имени. Совпадение имён двух объектов одного типа в шаблоне даёт один ID –
  приемлемо, т.к. валидатор Zabbix требует уникальности имён.
- **Значки ошибок пока не привязываются:** `range` диагностик движка V1 =
  `null` (привязка пути к AST – задача D1). `attachDiagnostics` уже есть и
  работает по диапазону; после D1 значки появятся без изменений в дереве.

## F1 (2026-12-14)

- **Справочник видимости R0 (`docs/ui-reference/visibility/item.json`) непригоден:**
  скрипт захвата брал текст `tr`/`[class*="row"]` без фильтрации скрытых
  элементов – все 19 типов получили одни и те же 18 строк таблиц/кнопок
  («NameValue», «TypeIntervalPeriod»…), а не подписи полей формы. Источник
  истины по видимости – PHP `CItemData::fieldSwitchingConfiguration()`
  (switcher'ы `for_type`, `for_authtype`, `for_http_auth_type`, `for_traps`,
  `for_value_type`) и условия `if` схемы 8.2; тест
  `test/unit/forms-item.test.ts` кодирует матрицу из них. `capture.ts`
  исправлен (собирает id видимых `js-item-*-label` через `offsetParent`);
  справочник нужно перегенерировать человеком: `npm run reference`.
- **`allowed_hosts` у HTTP_AGENT виден только при `allow_traps=YES`** (switcher
  `for_traps` + условие `if` схемы; для TRAP – всегда). Раскладка исправлена,
  в `docs/forms/item.md` строка 58 обновлена.
- **`interface_ref` – поле схемы 8.2 без строки формы:** экспортер пишет ссылку
  на интерфейс хоста (`CConfigurationExportBuilder`), поле формы «Host
  interface» (`interfaceid`) в файл не экспортируется. Добавлено в исключения
  `docs/forms/item.md`; строка про `uuid` убрана – в ветке item схемы 5.0–8.2
  `uuid` нет (он есть на уровне шаблона/групп).
- **`passphrase` хранится в поле `password`:** форма привязывает
  `CTextBox('passphrase', $item['password'])`, JS синхронизирует password ↔
  passphrase при смене `authtype` (SSH). Строка раскладки `passphrase` имеет
  `path: password`; в схеме отдельного поля `passphrase` нет.
- **`scripts/reference/capture.ts` получил `/// <reference lib="dom" />`:**
  `tsc` (lib ES2022, без DOM) давал 8 ошибок на `document` внутри
  `page.evaluate`-колбэков; точечная правка вместо добавления DOM во все
  lib проекта.
- **`docs/ui-reference/` добавлен в `.prettierignore`:** HTML/PNG/JSON там –
  снимки Playwright (`npm run reference`), а не исходники: их нельзя
  переформатировать, не исказив эталон; та же категория, что `schemas/` и
  `test/fixtures/`. `.vscode/settings.json` и `docs/compose.yaml` отформатированы
  Prettier (отступы/кавычки), содержимое не изменено.

## D1a (2026-12-14)

- **Модель не умеет смотреть изображения** – карточка D1 это предусматривает
  («сообщить об этом и опираться на структурный тест»). Сверка галереи –
  структурная: `test/forms/structure.spec.ts` (54 теста: цвета только
  `--vscode-*`, шим покрывает все переменные, все примитивы галереи,
  классы совпадают с эталоном `docs/ui-reference/`, ширины =
  `ZBX_TEXTAREA_*_WIDTH` из `defines.inc.php`) плюс headless-проверка
  computed-стилей (маски значков, container query, вкладки, темы).
  PNG в `docs/shots/` – для глазами человека.
- **Примитивы используют имена классов Zabbix как есть** (`.form-grid`,
  `.radio-list-control`, `.ui-tabs-nav`, `.table-forms-separator`,
  `.btn-link`, `.element-table-add/remove`, `.drag-icon`, `.checkbox-radio`,
  `.form-label-asterisk`…): структурное сравнение с эталоном становится
  прямым. Общая область – обёртка `.zbx-form` (локальные переменные
  `--zbx-*`, контейнер `container: zbx-form / inline-size`).
- **Значки – инлайновые SVG (data URI) через CSS mask:** шрифт значков
  Zabbix – внешний ресурс (запрещён). Пути глифов взяты из
  `.zabbix/sass/icons/svg/` (источник того же шрифта): drag-handle (viewBox
  обрезан до полосы точек), help, remove, pencil, i (бейдж предупреждения).
  Цвет глифа – `currentColor` → `--vscode-icon-foreground`.
- **Шим тем для браузера (`src/webview/styles/themes.css`):** значения из
  `extensions/theme-defaults/themes` репозитория microsoft/vscode
  (`2026-light`, `2026-dark` – полные и канонические; `hc_black` содержит
  только 14 переопределений). `hc-dark` – приближение: `hc_black` поверх
  `2026-dark` с выравниванием поверхностей в чёрный и рамок в контрастный
  акцент. Внутри VS Code webview файл не подключается – хост передаёт
  настоящие значения активной темы.
- **Select – нативный `<select>`**, оформленный темами, вместо webview-
  компонента `z-select` Zabbix (button + `ul.list`): выпадающий список –
  единственное разрешённое исключение из запрета всплывающих панелей, и
  нативный контрол получает `color-scheme` темы. Структура эталона
  (`z-select`) зафиксирована в `docs/ui-reference/` для D1c.
- **Состояния:** выбранная радиокнопка/чекбокс – `--vscode-list-activeSelection*`
  (семантика выделения VS Code); галочка – `--vscode-textLink-foreground`
  (в Zabbix `#0275b8` = его цвет ссылок); бейджи помощи/предупреждения –
  `--vscode-badge-*` / `--vscode-activityWarningBadge-*`.
- **Ширины полей – шесть как в Zabbix** (`defines.inc.php`: TINY 75, SMALL
  150, MEDIUM 270, STANDARD 453, BIG 540, full 100%), инлайном, как в
  PHP-видах. Контракт `view.ts` сжимает их в четыре
  (small/medium/standard/full) – маппинг уже описан в его комментарии.
- **`playwright` объявлен в devDependencies:** до D1a он стоял в node_modules
  «extraneous» (использовался только `capture.ts` из R0); `npm run shots`
  должен воспроизводиться чистой установкой.
- **Узкая панель (< 600 px): подписи над полями** через container query
  `@container zbx-form (max-width: 600px)` (`container-type: inline-size`
  на `.zbx-form`; Chromium ≥ 105 – поддерживается и в webview VS Code).

## D1b (2026-12-14)

- **Рендерер – чистая функция** `renderFormHtml(layout, values, opts)`
  (`src/webview/form/render.ts`): `FormLayout` + значения по путям →
  HTML-строка, без DOM и vscode. Все значения/подписи экранируются
  (`escapeHtml`), поэтому вставка результата в webview безопасна (правило
  D1 про `innerHTML` с данными файла выполнено на уровне рендерера).
  `opts.options` – разрешённые опции `optionSource`-строк (в webview придёт
  из `options-result`, в предпросмотре – мок), `opts.version` – версия
  файла: строки `since` старше версии скрыты.
- **Моки = данные эталона** (`src/webview/form/item.mock.ts`): capture
  «Available memory» / `vm.memory.size[available]` (Zabbix agent, Numeric
  (unsigned), тег component=memory, 0 preprocessing-шагов, без value map).
  Структурный тест сравнивает нашу форму с эталоном для тех же значений
  (требование карточки D1b), поэтому моки взяты из capture, а не выдуманы.
- **Структурный тест** (`test/forms/structure.spec.ts`): из каждой активной
  панели эталона и из нашей панели извлекаются пары «подпись – тип
  контрола» (adjacency `<label>…</label><div class="form-field">`,
  классификация по маркерам – одни и те же имена классов у нас и в Zabbix).
  Допустимые расхождения закодированы константами `REFERENCE_ONLY` /
  `OUR_ONLY` / `TYPE_ALLOWS` и описаны в `docs/forms/item.diff.md`
  (Parent items, Host interface, Custom intervals; Timeout/History/Trends –
  радиокнопки UI-состояния; Value mapping – multiselect → select;
  Type of information на Preprocessing при 0 шагов).
- **Типы контролов по маркерам**: таблица проверяется раньше
  `z-textarea-flexible` (в эталонной таблице тегов ячейки –
  `z-textarea-flexible singleline`, иначе классификация путалась);
  содержимое подписи в регулярке не должно допускать `</label>` (ленивый
  поиск «переползал» на следующие подписи и склеивал пары).
- **Страница предпросмотра** `src/webview/form/item-preview.html` +
  `preview.ts` (бандл `dist/form-preview.js`, `npm run preview:build`):
  три кнопки тем и вкладки как в галерее D1a; ширины колонки подписей по
  вкладкам (168/100/139 px – из эталона) – стилем страницы, рендерер их не
  задаёт. `npm run shots` теперь дополнительно снимает
  `docs/shots/item-<вкладка>-<тема>.png` (эталон сверки –
  `docs/ui-reference/item-<вкладка>.png`; модель изображения не смотрит –
  сверку делает человек, как в D1a).
- **Не реализовано в D1b (записано в handoff):** вложенные колонки
  `TableColumn.columns` и выбор объекта с поиском – D1c; `control: code`
  рисуется textarea (multilineinput Zabbix – часть правок); подписи секций
  `FormSection.label` не рендерятся (во всех раскладках F1 – null).

## D1c (2026-12-14)

- **Выбор объекта с поиском** – multiselect с поиском для `optionSource`-строк
  видов `items/valuemaps/host-groups/templates/triggers` (мастер-айтем, value
  map, группа, шаблон, триггер): `.multiselect-control` > `.multiselect`
  (скрытый input – значение по `path`, видимый – подпись, `placeholder="type
here to search"`) + выпадающий список `.multiselect-available` (единственное
  разрешённое исключение из запрета всплывающих панелей). Виды-перечисления
  (`inventory-fields`, `telemetry-columns`, `macros`) – нативный select, как
  z-select в эталоне. Отличия от Zabbix (в `item.diff.md`): нет токена
  выбранного значения (подпись в поле поиска), нет кнопки Select (открывает
  popup – запрещён), фильтрация и выбор – JS webview/предпросмотра.
- **Шаги препроцессинга** – рендерер рисует таблицу `preprocessing` списком
  `ul.preprocessing-list` (повторение `item.edit.preprocessing.tab.php`:
  `.preprocessing-step` с drag, `.step-name`, `.step-parameters`,
  `.step-on-fail`, `.step-action` + `.on-fail-options`). Признак – стабильный
  id строки раскладки (`preprocessing`), а не поле контракта: `view.ts` не
  менять, а в контракте нет флага «список шагов». Блок Custom on fail
  раскрывается на месте CSS `:has()` по чекбоксу (Chromium ≥ 105 – тот же
  базлайн, что container queries D1a); состояние чекбокса – из
  `error_handler` (≠ ORIGINAL_ERROR/пусто). Шапка скрыта при 0 шагов и Add
  disabled – как в эталоне. Кнопки Test/Test all steps не рисуются (правило
  D1). Select'ы Type/Custom on fail пустые – в раскладке нет `options`
  (запрос в `docs/handoff/D1-requests.md`).
- **Вложенные колонки и карточки overrides** – `TableColumn.columns`
  рендерятся вложенной таблицей в детализации строки: строка-сводка
  (групповые колонки – пустые ячейки) + кнопка `.btn-icon.icon-pencil`
  (`data-expand-target`, `aria-expanded`) + скрытый `<tr
class="form_row-details">` с блоками `.nested-table-block` (условия
  таблицей, операции списком с вложенными полями). Записи вложенной
  таблицы – массив по точечному `path` группы внутри записи строки
  (`filter.conditions`). Подключение overrides – когда F1 добавит
  раскладку discovery-rule (запрос в `D1-requests.md`); механизм покрыт
  юнит-тестами на синтетической раскладке.
- **Value maps – таблица соответствий на вкладке** не реализована: раскладки
  value map/template нет (F1); механизм – обычная `control: table`, запрос в
  `D1-requests.md`.
- **Скриншоты D1c** – `npm run shots` снимает сценарий `?scenario=d1c`
  (`item.mock-d1c.ts`: Dependent item «Memory utilization» из корпуса 8.0,
  master item, два шага препроцессинга – свёрнутый и раскрытый Custom on
  fail): `docs/shots/item-d1c-<вкладка>-<тема>.png`. Модель изображения не
  смотрит (как в D1a/D1b) – сверка PNG с эталоном за человеком; структурная
  сверка карточки шага – с эталонным `<template
class="js-preprocessing-steps-tmpl">` (`test/forms/structure.spec.ts`).
- **Проверка «нет модальных окон»** – структурный тест сканирует код
  `src/webview/` на `<dialog`, `showModal(`, `dialogue_class`, классы
  диалогов Zabbix; ссылки на SCSS-источники в комментариях
  (`_overlay-dialogue.scss`) разрешены.
