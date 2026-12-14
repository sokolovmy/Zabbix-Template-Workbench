# D1b. Форма Item из раскладки (отрисовка + структурный тест + скриншоты)

## Сделано

- `src/webview/form/render.ts` – чистая функция `renderFormHtml(layout,
values, opts?)`: вкладки → панели → `.form-grid` строки «подпись – поле»
  примитивами D1a; видимость строк – `visibleIf` (`evaluateVisible`) и
  `since` против `opts.version`; контролы text/textarea/select/radio/
  checkbox/number/interval/code/table; таблицы: drag-колонка, ячейки по
  колонкам раскладки (видимость ячейки – `visibleIf` колонки над значением
  строки), Remove в строке, Add под строками; `optionSource`-select берёт
  опции из `opts.options[rowId]` (иначе пустой); всё экранируется.
- `src/webview/form/item.mock.ts` – моки = данные эталона («Available
  memory», `vm.memory.size[available]`, Zabbix agent, Numeric (unsigned),
  тег component=memory, 0 шагов preprocessing, без value map) + 32 поля
  inventory из capture.
- `src/webview/form/item-preview.html` + `preview.ts` – страница
  предпросмотра: три кнопки тем, вкладки, естественная высота; ширины
  колонки подписей по вкладкам (168/100/139 px – из эталона) стилем
  страницы. Бандл `dist/form-preview.js` (`npm run preview:build`),
  `npm run shots` строит его и снимает `docs/shots/item-<вкладка>-<тема>.png`.
- `test/forms/structure.spec.ts` – структурный тест: пары «подпись – тип
  контрола» из активных панелей эталона против нашей формы для тех же
  данных (3 вкладки + названия вкладок + звёздочки обязательных).
  `test/unit/forms-render.test.ts` – 20 тестов рендерера (экранирование,
  since, видимость, состояния, таблицы, optionSource).
- `docs/forms/item.diff.md` – допустимые расхождения (Parent items, Host
  interface, Custom intervals; Timeout/History/Trends радиокнопки; Value
  mapping multiselect → select; Type of information при 0 шагов; drag в
  tags; ширины select).

## Проверка

    npm run typecheck && npm run test:unit && npm run format:check
    npm run shots   # + 9 PNG item-<вкладка>-<тема>; сверка с эталоном – человек

## Известные проблемы / дальше

- Модель не смотрит изображения (как в D1a): сверка PNG с эталоном –
  человек; headless-DOM-проверка предпросмотра прошла (вкладки, темы,
  значения, 0 ошибок консоли).
- D1c: вложенные колонки `TableColumn.columns`, выбор объекта с поиском
  (master item, value map), карточки preprocessing-шагов; `control: code`
  сейчас textarea; подписи секций (`FormSection.label`) не рендерятся (в
  раскладках F1 – null). Раскладки F1 и `view.ts` не менялись.
