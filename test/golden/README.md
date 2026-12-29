# Эталонные шаблоны «со всеми фичами»

    npm run golden:generate -- 5.0     # test/golden/5.0/template.xml по схеме
    npm run test:golden                # плагин на эталоне, Zabbix не нужен
    ZBX=<каталог с ui/ 5.0> npm run test:golden   # результат добавления проверяет PHP Zabbix
    ZBX=<каталог с ui/ 5.0> php test/golden/validate.php test/golden/5.0/template.xml

Нужны PHP с расширениями xml и mbstring и checkout `ui/` той же версии:

    git -C .zabbix worktree add ../.zabbix-5.0 origin/release/5.0

## Эталон из живого Zabbix

`template.xml` – это экспорт Zabbix после импорта сгенерированного файла. Обновить:

    npm run golden:generate -- 5.0
    ZABBIX_URL=http://localhost:8080/api_jsonrpc.php python3 test/golden/roundtrip.py test/golden/5.0/template.xml

База Zabbix должна быть чистой. PHP-валидатор проверяет только формат:
правила API (совместимость полей, ссылки, уникальность) виден лишь при импорте.

- `npm run test:golden` и `test:compat*` идут в несколько процессов: по числу ядер или `TEST_SHARDS=n`.
