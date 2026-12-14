# D1a. Примитивы формы (галерея)

## Сделано

- `src/webview/styles/zbx-form.css` – примитивы: сетка «подпись – поле»
  (`.form-grid`, `--label-width`), звёздочка обязательных
  (`.form-label-asterisk`), шесть стандартных ширин (75/150/270/453/540 px +
  100%, инлайн как в PHP-видах), textarea, select, радиокнопки
  (`.radio-list-control`), чекбоксы с состояниями (`.checkbox-radio`), вкладки
  (`.ui-tabs-*`), таблица с серой шапкой (`.table-forms-separator`), значки
  drag/remove/help/pencil/warning (SVG data URI через mask – шрифт значков
  Zabbix запрещён), кнопки `.btn`/`.btn-grey`/`.btn-link`/`.btn-icon`, ссылки
  Add/Remove (`.element-table-add/remove`), подсказка (`.form-fields-hint`),
  узкая панель < 600 px (подписи над полями, `@container zbx-form`). Цвета –
  только `var(--vscode-*)`; имена классов – как в Zabbix; область – `.zbx-form`.
- `src/webview/styles/themes.css` – шим `--vscode-*` для браузера (light/
  dark/hc-dark; значения – 2026-light/2026-dark/hc_black из microsoft/vscode,
  hc-dark – приближение, см. DECISIONS). В webview не подключается.
- `src/webview/gallery/gallery.html` – галерея всех примитивов: три кнопки
  тем, рабочие вкладки, форма в естественную высоту без рамки и ползунка.
- `scripts/shots.ts` + `npm run shots` / `shots:build` – Playwright (Chromium,
  file://) → `docs/shots/gallery-primitives-<тема>.png` (полная страница,
  1200×900); флаги запуска с fallback под песочницу агента.
- `test/forms/structure.spec.ts` – структурный тест (54 теста); vitest
  config расширен на `test/forms/**/*.spec.ts`; `playwright` объявлен в
  devDependencies (раньше extraneous).

## Проверка

    npm run typecheck && npm run test:unit && npm run format:check
    npm run shots   # PNG в docs/shots/ (сверка глазами – человек)

## Известные проблемы / дальше

- Модель не смотрит изображения: сверка галереи – структурная (тест +
  headless computed-стили), глазами смотрит человек по PNG.
- D1b: образец структуры примитивов – `gallery.html` (классы и вложенность);
  `view.ts` и раскладки F1 не менялись; структурный тест `<форма>-<вкладка>` –
  задача D1b. Select нативный (не `z-select`) – свой контрол для D1c.
