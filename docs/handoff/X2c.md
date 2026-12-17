# X2c. Дерево, свойства, правка и удаление в XML и JSON

## Сделано

- Ядро переведено на слой X2a (`parseDocument`): `model/model.ts`
  (`buildModel(text, schemasDir, format?)`), `form/locate.ts`,
  `form/options.ts`, `semantic/index.ts`, `delete/index.ts`.
- `form/locate.ts`: сегменты `editPath` по формату – sequence: индекс
  (YAML/JSON), mapping: ключ записи (XML: `item`, `item1`, …);
  `locateObjects/locateObject/nodeAtOffset` принимают формат.
- `document.ts`: `formatForLanguage(languageId)` – язык → формат (undefined – детект по содержимому).
- Extension-гейты на `parseDocument(...).version`: `tree.ts`, `properties.ts`
  (форма, «Применить», черновики), `delete.ts` (каскадное удаление).
- «Применить»: `applyEdits` определяет формат по тексту; пути ops – из
  `locate`; переименования (F3) и каскад (F4) – через общий индекс/обход.
- XML-перенумерация тегов при удалении – в ядре W2; закреплена тестом.
- Контракт T1: `BuildModel` с третьим параметром `format?`.

## Публичные интерфейсы

- `buildModel(text, schemasDir, format?)`, `locateObjects(text, format?)`,
  `locateObject(text, nodeId, format?)`, `nodeAtOffset(text, offset, format?)`.
- `formatForLanguage(languageId?)` – src/core/document.ts.

## Команды проверки

    npm run typecheck && npm run test:unit && npm run test:host && npm run build && npm run format:check

- `test/unit/x2c-roundtrip.test.ts` (4): round-trip побайтно в трёх форматах
  (смена → валидация → возврат) и перенумерация XML при удалении item.
- `test/host/wiring.test.ts`: 13/13 – выбор узла показывает свойства и
  «Применить» вызывает `applyEdit` в xml и json (fake-vscode: `FakeWebviewView`,
  `webviews`, `appliedEdits`).

## Известные проблемы

- Раскладки форм только item (F1); выбор других узлов – пустая форма.
- Host-тесты X2c добавлены вместе с исправлением (порядок красный→зелёный
  нарушен: дефект проявлялся только в wiring-слое).
- Интеграционный прогон в VS Code – человек в X3.
