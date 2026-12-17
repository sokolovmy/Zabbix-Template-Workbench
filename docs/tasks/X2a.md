# X2a. Слой «формат документа» и активация

Этап: M6. Зависимости: X0, X1, P2, P3.

## Читать

Публичные API `src/core/parse/yaml.ts`, `xml.ts`, `json.ts`, `src/core/versions.ts`, `src/extension/extension.ts`, `src/extension/diagnostics.ts`, `package.json`, файлы из `test/host/`.

## Проблема

Определение версии ищет только `zabbix_export:` в YAML, диагностика вызывает `parseYaml`. XML и JSON в расширении не подключены. `activationEvents` пуст, поэтому расширение не запускается при открытии файла, пока не открыта панель Zabbix.

## Сделать

- `src/core/document.ts` с функцией `parseDocument(text, languageId)`, которая возвращает формат, AST, ошибки и версию для YAML, XML и JSON.
- Формат определяется по языку и содержимому (`<zabbix_export>` в XML, ключ `zabbix_export` в JSON).
- Весь код расширения использует только её, прямой вызов `parseYaml` вне ядра запрещён тестом на `grep`.
- Селектор документов: языки yaml, xml, json, схемы `file` и `untitled`.
- В `package.json`: `activationEvents` `onLanguage:yaml`, `onLanguage:xml`, `onLanguage:json`.

## Тесты

Один и тот же шаблон в трёх форматах даёт одинаковый набор диагностик по путям, для каждой мутации из X1.

## Правило (из X0)

Сначала добавить в `test/host/` падающий тест на дефект (например, «расширение активируется при открытии xml и json»), потом исправлять. Поддельный `vscode` (`test/host/fake-vscode.ts`) дополнять по мере надобности.

## Готово, когда

Unit-тесты проходят, `npm run build` проходит.
