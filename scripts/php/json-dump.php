<?php
/**
 * P3: дамп CJsonImportReader::read() для каждой *.json фикстуры в типизированный
 * JSON (<файл>.parsed.json) – золотые файлы юнит-теста парсера и сверки с
 * valueFromAst. Формат тот же, что и у xml-dump.php / yaml-dump.php (class-enc.php
 * yenc()). Файлы *.parsed.json (собственные дамп-артефакты) пропускаются.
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

function find_json(string $dir): array {
    $files = [];
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir));
    foreach ($it as $f) {
        $name = $f->getFilename();
        $isArtifact = str_ends_with($name, '.parsed.json') || str_ends_with($name, '.expected.json');
        if ($f->isFile() && strtolower($f->getExtension()) === 'json' && !$isArtifact) {
            $files[] = $f->getPathname();
        }
    }
    sort($files);
    return $files;
}

if (($argv[1] ?? '') !== '--corpus') {
    fwrite(STDERR, "usage: php scripts/php/json-dump.php --corpus <dir>\n");
    exit(1);
}
$dir = realpath($argv[2] ?? '');
if ($dir === false || !is_dir($dir)) {
    fwrite(STDERR, "corpus directory not found: ".($argv[2] ?? '')."\n");
    exit(1);
}

$reader = new CJsonImportReader();
$files = find_json($dir);
$ok = 0;
$fail = 0;
foreach ($files as $file) {
    try {
        $data = $reader->read(file_get_contents($file));
    } catch (Exception $e) {
        fwrite(STDERR, "$file: ".$e->getMessage()."\n");
        $fail++;
        continue;
    }
    $json = json_encode(yenc($data), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false || file_put_contents($file.'.parsed.json', $json."\n") === false) {
        fwrite(STDERR, "$file: cannot write .parsed.json\n");
        $fail++;
        continue;
    }
    $ok++;
}
fwrite(STDOUT, "json-dump: $ok dumped, $fail failed (".count($files)." files)\n");
exit($fail > 0 ? 1 : 0);