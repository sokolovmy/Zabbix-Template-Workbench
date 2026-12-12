<?php
/**
 * P1: дифференциальный набор YAML-кейсов. Записывает test/fixtures/yaml-probe.json:
 * [{c: <yaml>, ok, d|e}] – эталон CYamlImportReader::read(); тест
 * test/unit/yaml-probe.test.ts сверяет с ним TS-парсер (включая случай, когда
 * reader отклоняет скалярный документ – там достаточно non-mapping root).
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
    fwrite(STDERR, "ZBX checkout ".($head === '' ? 'unreadable' : $head)
        ." != zabbix.lock $lock; run: git -C $zbx checkout $lock\n");
    exit(1);
}

require __DIR__.'/bootstrap.php';
require __DIR__.'/class-enc.php';

$cases = [
  "a: ''", "a: \"\"", "a: 5", "a: '5'", "a: +5", "a: -5", "a: 5.", "a: .5", "a: +.5",
  "a: 0777", "a: 0o17", "a: 1_000", "a: 0x1F", "a: 1e5", "a: true", "a: TRUE", "a: false",
  "a: yes", "a: on", "a: null", "a: Null", "a: ~", "a:", "a: 2026-12-11", "a: 2026-12-11T08:30:00Z",
  "a: 2026-12-11 08:30:00", "a: 2026-12-11T08:30:00+03:00", "a: 2026-12-11T08:30:00.5Z",
  "a: 2026-12-11T08:30:00+3", "a: 2026-1-1", "a: 2026-12-11 8:30", "a: 999-12-01",
  "a: 2026-12-32", "a: 2026-12-11T25:00:00Z", "a: 2026-12-11T24:00:00Z", "a: 2026-12-11T23:60:00Z",
  "a: .inf", "a: -.Inf", "a: .nan",
  "a: 'x''y'", "a: \"x\\ty\"", "a: \"x\\Ny\"", "a: \"\\\\\"", "a: \"x\\u0041y\"",
  "a: |\n  line1\n  line2\n", "a: |+\n  x\n\n", "a: |-\n  x\n\n", "a: >\n  x\n  y\n",
  "a: >-\n  x\n\n", "a: |-\n  x", "a: |\n", "a: |5\n   x\n", "a: |2\n  x",
  "a: >\n  x\n\n  y\n", "a: >\n  x\n   ind\n  y\n", "a: |\n  x\n\n  y\n",
  "a: | # c\n  x\n", "a: >+\n  x\n\n", "a: |\n  x\n\n  # not a comment\n  y\n",
  "a: !!str 5", "a: !!float 3", "a: !!binary aGVsbG8=", "a: !php/const PHP_EOL", "a: !php/object x",
  "a: [1, 2]", "a: [a, ! b]", "a: {b: 1}", "a: {1: x, '01': y}", "a: []", "a: {}", "a: {a: , b: 1}",
  "a: [,]", "a: ]", "a: [x: 1]", "a: [{a: 1}, [2]]", "a: {b: {c: [1]}}", "a: [{b: [c, 2]}, x]",
  "- 5\n- '5'", "- a: 1\n  b: 2\n- c", "-\n- x", "- |-\n  t\n- y",
  "5: x", "012: x", "-2: x", "2026-12-11: x", "a: &ref x\nb: *ref", "- &r 1\n- *r",
  "a: &t true\nb: *t", "a: &x 1\nb: *x\nc: *x",
  "a: b # c", "a: 'b # c'", "a: 'x\ny'", "a: \"b\nc\"", "a: x\n  y\nz: 1",
  "a: x\ty", "a  : b", "12345678901234567890", "a: 12345678901234567890123", "a: 'x ' ", "foo\nbar",
  "zabbix_export:\n  version: '6.0'\n", "a: b:\n", "a: ':x'", "a: b\nc: [\n1,\n2]",
  "a: {b: 1,\nc: 2}", "a: \"x\\\"y\"", "a: |2-\n   x\n  y\n",
  "%YAML 1.2\n---\na: 1\n", "---\na: 1\n...\n", "# c\na: 1\n", "a: 1\n# c\nb: 2\n",
  "a:\n  b:\n    c: 1\n", "a:\n- 1\n- 2\n", "a:\n\nb: 1\n", "a: '  '", "a: '  x '",
  "a:\n  x\nb: 1", "a: 1\r\nb: 2\r\n", "a: |\r\n  x\r\n", "   \n", "# only comment\n", "",
];
$errorCases = [
  "true: x", "1.5: x", "a: *ref", "!foo {a: 1}", "a: {a: 1, a: 2}", "a: [1, 2",
  "- a: 1\nb: 2", "a: 1\n- b", "? a", "\ta: 1", "a: x: y: z", "a: |5\n     x\n  y",
  "a: 'a", "---\na: 1\n---\nb: 2\n", "a: !", "- x\ny: 1", "a: '' \n b: 1", "- 'a b'\n  c",
];

$reader = new CYamlImportReader();
$out = [];
foreach ([...$cases, ...$errorCases] as $c) {
    try {
        $data = $reader->read($c);
        $out[] = ['c' => $c, 'ok' => true, 'd' => yenc($data)];
    }
    catch (Exception $e) {
        $out[] = ['c' => $c, 'ok' => false, 'e' => $e->getMessage()];
    }
}
file_put_contents(
    $root.'/test/fixtures/yaml-probe.json',
    json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT)."\n"
);
$ok = count(array_filter($out, fn($x) => $x['ok']));
fwrite(STDOUT, "yaml-probe: ".count($out)." cases, $ok ok, ".(count($out) - $ok)." errors\n");
