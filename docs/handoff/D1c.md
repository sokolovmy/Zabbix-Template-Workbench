# D1c. Вложенные таблицы без диалогов (рендерер + предпросмотр + тесты)

## Сделано

- `src/webview/form/render.ts`:
  - выбор объекта с поиском: `optionSource`-строки видов
    items/valuemaps/host-groups/templates/triggers → multiselect
    `.multiselect-control` (скрытый input – значение, видимый – подпись,
    список `.multiselect-available`); виды-перечисления – нативный select;
  - шаги препроцессинга: таблица `preprocessing` → `ul.preprocessing-list`
    (карточки `.preprocessing-step` + `.on-fail-options`, раскрытие на месте
    через CSS `:has()` по чекбоксу; шапка скрыта при 0 шагов, Add disabled;
    без кнопок Test);
  - вложенные колонки `TableColumn.columns`: строка-сводка + скрытый
    `<tr class="form_row-details">` с вложенными таблицами (карточки
    overrides; подключатся с раскладкой discovery-rule).
- `src/webview/styles/zbx-form.css`: стили multiselect, списка шагов
  (размеры из `_screen.scss`: step-name 205/on-fail 100/action 188 px) и
  детализации; цвета только `--vscode-*`.
- `src/webview/form/item.mock-d1c.ts` + `preview.ts` (сценарий
  `?scenario=d1c`, фильтрация списков, выбор опции, раскрытие строк) +
  `scripts/shots.ts` (`item-d1c-<вкладка>-<тема>.png`, 6 PNG; на Item
  раскрыт список master item).
- Тесты: `test/unit/forms-d1c.test.ts` (17), `test/forms/structure.spec.ts`
  (карточка шага = порядок классов эталонного template; в коде webview нет
  модальных окон; TYPE_ALLOWS Value mapping → multiselect).
- `docs/forms/item.diff.md` обновлён; запросы к раскладкам –
  `docs/handoff/D1-requests.md` (options колонок type/error_handler;
  раскладка discovery-rule с overrides; раскладка value map).

## Проверка

    npm run typecheck && npm run test:unit && npm run format:check
    npm run shots   # + 6 PNG item-d1c-*; headless-DOM: :has(), фильтр
                    # multiselect (6→1), выбор/восстановление, 0 ошибок консоли

## Известные проблемы / дальше

- Модель не смотрит изображения (как в D1a/D1b): сверка PNG с эталоном –
  человек; структурная сверка карточки шага – с эталонным template.
- Select'ы Type/Custom on fail пустые (нет `options` в раскладке F1);
  Parameters – одно поле (в Zabbix – набор полей по типу шага).
- Overrides и таблица value map: механизм готов, нет раскладок (запросы в
  `D1-requests.md`). Раскладки F1 и `view.ts` не менялись.
