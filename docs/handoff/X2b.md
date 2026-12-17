# X2b. Дополнение, подсказки, подсветка во всех форматах

## Сделано

- Контракты: `SourceFormat`, `format?` в `CompletionContext`, `BuildValueOffsets`, `CollectSemanticTokens`.
- `core/complete`: контекст позиции и поле по формату (XML – содержимое тега,
  JSON – внутри строки); вставки: XML – пара тегов, JSON – кавычки и запятая;
  константы в JSON в кавычках; сниппеты по формату; quick fix: удаление ключа –
  пара тегов (XML) / запись (JSON), добавление – синтаксис формата.
- `extension/completion.ts`: контекст по AST (самый вложенный mapping в
  позиции; спуск по схеме: XML – запись с именем префикса, YAML/JSON –
  элемент последовательности); гейт – `parseDocument`. `extension/hover.ts`:
  поле по формату (XML – последний открывающий тег, JSON – последний `"key":`).
- `core/highlight/valueMap.ts`: карты экранирования XML (сущности, `&#dd;`,
  `&#xhh;`) и JSON (`\n`, `\"`, `\uXXXX`); обход и `collectSemanticTokens` с
  форматом; `extension/highlight.ts` – гейт и формат.
- Quick fix «взять в кавычки» в коде нет (Union `QuickFixId` из E2) –
  ограничение «только YAML» выполняется по умолчанию.
- Фикстура `nested-code.{yaml,xml,json}` (params SCRIPT) для токенов.

## Публичные интерфейсы

- `contextFromInfo(info, position, version, schemasDir, text)`,
  `getCompletionContext(text, position, version, schemasDir, format)`.
- `buildValueOffsets(text, node, format?)`, `collectSemanticTokens(text, version, format?)`.

## Команды проверки

    npm run typecheck && npm run test:unit && npm run test:host && npm run build && npm run format:check

- `test/unit/x2b-formats.test.ts` (13): вставки ключей в трёх форматах,
  диапазоны quick fix, токены вложенного кода, карты xml/json (рассогласование
  – null).
- `test/host/wiring.test.ts`: 9/9 – completion/hover/semantic tokens в xml и
  json (fake-vscode: `SemanticTokens`, `appendMarkdown`, `getWordRangeAtPosition`).

## Известные проблемы

- Позиции вне mapping'ов (пустой файл, EOF) – fallback на контекст zabbix_export.
- Интеграционный прогон в VS Code – через контейнер (Electron в песочнице macOS не стартует, DECISIONS A0).
