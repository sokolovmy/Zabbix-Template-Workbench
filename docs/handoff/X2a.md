# X2a. Слой «формат документа» и активация

## Сделано

- `src/core/document.ts`: `parseDocument(text, languageId?)` → `{format,
document, errors, version}` для yaml/xml/json; `detectFormat` по языку и
  содержимому; `isZabbixDocument`; `DOCUMENT_SELECTOR` (yaml/xml/json ×
  file/untitled); версия – по формату.
- `validateDocumentCore` идёт через `parseDocument`; корень `zabbix_export` и
  позиции missing-version/unsupported – из AST; `ValidateContext.format` из
  документа.
- Гейт провайдера – `isZabbixDocument`; общий селектор у completion/hover/
  quickfix/highlight; completion разбирает через `parseDocument` (прямого
  `parseYaml` в extension нет – grep-тест).
- `package.json`: `activationEvents` onLanguage:yaml/xml/json.
- Из `src/core/versions.ts` удалены текстовые хелперы X1
  (`isZabbixExportFile`, `zabbixExportKeyRange`, `versionRange`) – AST-диапазоны.
- Фикстуры `test/fixtures/document/*.{yaml,xml,json}`: база и мутанты X1.

## Публичные интерфейсы

- `parseDocument(text, languageId?): DocumentInfo`, `detectFormat(text,
languageId?)`, `isZabbixDocument(text)`, `DOCUMENT_SELECTOR` –
  src/core/document.ts.
- `validateDocumentCore(text, schemasDir, languageId?)`.

## Команды проверки

    npm run typecheck && npm run test:unit && npm run test:host && npm run build && npm run format:check

- `test/unit/document.test.ts`: формат/версия/селектор; для каждого мутанта X1
  набор `code:path` одинаков в трёх форматах; grep-тест на парсеры.
- `test:host`: 4/4 – активация и селекторы больше не красные.

## Известные проблемы

- completion/hover/highlight/quickfix срабатывают в xml/json, но внутри ещё
  yaml-гейты (пустой результат) – поведение в трёх форматах это X2b.
- Дерево и форма строятся из YAML-AST (модель P1); xml/json – следующие задачи.
- Интеграционный прогон в VS Code – после X2b (Electron в песочнице abort).
