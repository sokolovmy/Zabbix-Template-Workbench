# Эталонные шаблоны «со всеми фичами»

Первая команда пишет `test/golden/5.0/template.xml` по схеме, вторая проверяет плагин на
всех эталонах (Zabbix не нужен):

    npm run golden:generate -- 5.0
    npm run test:golden

## Эталон из живого Zabbix

`template.xml` – это экспорт Zabbix после импорта сгенерированного файла. Обновить:

    npm run golden:generate -- 5.0
    ZABBIX_URL=http://localhost:8080/api_jsonrpc.php \
        npm run golden:roundtrip -- test/golden/5.0/template.xml

База Zabbix должна быть чистой. Только настоящий импорт проверяет правила API:
совместимость полей, ссылки и уникальность.

`GOLDEN_OUT=<каталог> npm run test:golden` сохраняет результаты действий плагина, чтобы
импортировать и их.
