<?php
/**
 * P3: дифференциальный набор JSON-кейсов. Записывает test/fixtures/json-probe.json:
 * [{c: <json>, ok, d|e}] – эталон CJsonImportReader::read(); тест
 * test/unit/json-probe.test.ts сверяет с ним TS-парсер. Для ошибочных кейсов
 * достаточно errors.length > 0 у парсера (тексты jsonc-parser свои, не PHP).
 *
 * Цитирование: одинарные кавычки PHP оставляют literal \n / \u0041 (JSON-escape
 * для парсера); двойные – вставляют реальные символы (сырой control char → ошибка).
 */
$root = realpath(__DIR__.'/../..');
$zbx_real = realpath(str_replace('\\', '/', getenv('ZBX')));
$zbx = $zbx_real === false ? '' : rtrim(str_replace('\\', '/', $zbx_real), '/');

$lock = trim((string)@file_get_contents($root.'/zabbix.lock'));
if ($lock === '') {
    fwrite(STDERR, "zabbix.lock not found or empty\n");
    exit(1);
}
exec('git -C '.escapeshellarg($zbx).' rev-parse HEAD 2>/dev/null', $out, $rc);
$head = $rc === 0 ? trim((string)($out[0] ?? '')) : '';
if ($head !== $lock) {
    fwrite(STDERR, "ZBX checkout ".($head === '' ? 'unreadable' : $head)." != zabbix.lock $lock; run: git -C $zbx checkout $lock\n");
    exit(1);
}

require __DIR__.'/bootstrap.php';
require __DIR__.'/class-enc.php';

// Валидные кейсы (принимаются и PHP, и парсером).
$cases = [
    // пустые контейнеры и базовые значения
    '{}', '[]', '{"a":1}', '[1,2,3]', '{"a":{"b":[true,null,"x"]}}',
    // скаляры верхнего уровня (читалка принимает, не null)
    '5', '"str"', 'true', 'false', '0', '-0', '1.5',
    // дубликаты ключей – не ошибка (значение последнего)
    '{"a":1,"a":2}', '{"a":1,"b":2,"a":3}',
    // числовые ключи и порядок (PHP сохраняет порядок исходного текста)
    '{"0":"x","1":"y"}', '{"b":1,"0":2,"a":3}', '{"2":"c","0":"a","1":"b"}',
    '{"01":1}', '{"-1":1}', '{"1.0":1}', '{"4294967296":1}',
    // числа
    '1e400', '-1e400', '9223372036854775807', '99999999999999999999', '1.5e3',
    // строки: escapes и пары суррогатов
    '{"a":"\u0041"}', '{"a":"\ud83d\ude00"}', '{"a":"line\nbreak"}',
    '{"a":"tab\there"}', '{"a":"quote\"back\\\\slash"}',
    // пробелы и переносы
    "  {\"a\" : 1}  ", "\n[\n1,\n2\n]\n", "\t{}\n",
    // реальный фрагмент шаблона
    '{"zabbix_export":{"version":"6.0","templates":[{"template":"T1","name":"T1"}]}}',
];

// Ошибочные кейсы (отклоняются и PHP-читалкой, и парсером).
$errorCases = [
    '', '   ', 'null',                              // пусто / верхний уровень null
    "\u{feff}{}",                                   // BOM
    '// c', '{} // c', '/* c */{}',                 // комментарии
    '[1,2,]', '{"a":1,}',                           // trailing comma
    '{"a":"unterminated}',                          // незакрытая строка
    '{}{}', '{} x', '[1] [2]',                      // лишний контент
    '{"a":01}', '{"a":+1}', '{"a":.5}', '{"a":1.}', '{"a":1e}', // битые числа
    '{"a":NaN}', '{"a":Infinity}',                  // не-JSON литералы
    '{"a":"\ud800"}', '{"a":"\udc00"}',             // одиночный суррогат
    '{"a":"\x41"}', '{"a":"\q"}',                   // невалидный escape
    '{a:1}', '{"a"::1}', '{:1}',                    // структура
    "{\"a\":\"x\ny\"}",                             // сырой control char в строке
    str_repeat('[', 512).'1'.str_repeat(']', 512),  // глубина > 511
];

$reader = new CJsonImportReader();
$out = [];
foreach ([...$cases, ...$errorCases] as $c) {
    try {
        $data = $reader->read($c);
        $out[] = ['c' => $c, 'ok' => true, 'd' => yenc($data)];
    } catch (Exception $e) {
        $out[] = ['c' => $c, 'ok' => false, 'e' => $e->getMessage()];
    }
}
file_put_contents(
    $root.'/test/fixtures/json-probe.json',
    json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT)."\n"
);
$ok = count(array_filter($out, fn($x) => $x['ok']));
fwrite(STDOUT, "json-probe: ".count($out)." cases, $ok ok, ".(count($out) - $ok)." errors\n");