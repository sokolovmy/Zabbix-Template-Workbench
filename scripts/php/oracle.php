<?php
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

function oracle_check(string $file): array {
    $format = CImportReaderFactory::fileExt2ImportFormat(
        pathinfo($file, PATHINFO_EXTENSION));
    try {
        $data = CImportReaderFactory::getReader($format)->read(file_get_contents($file));
        (new CImportValidator(new CImportValidatorFactory($format), $format))
            ->setStrict(true)->setPreview(true)->validate($data, '/');
        return ['ok' => true];
    }
    catch (Exception $e) {
        return ['ok' => false, 'error' => $e->getMessage()];
    }
}

if (($argv[1] ?? '') === '--corpus') {
    $dir = realpath($argv[2] ?? '');
    if ($dir === false || !is_dir($dir)) {
        fwrite(STDERR, "corpus directory not found: ".($argv[2] ?? '')."\n");
        exit(1);
    }
    $files = [];
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $f) {
        if (!$f->isFile() || str_ends_with($f->getFilename(), '.expected.json')) {
            continue;
        }
        $files[] = $f->getPathname();
    }
    sort($files, SORT_STRING);

    $total_ok = 0;
    $total_err = 0;
    $failed = false;
    $per = [];
    foreach ($files as $file) {
        $version = explode('/', substr($file, strlen($dir) + 1))[0];
        try {
            $result = oracle_check($file);
        }
        catch (Throwable $e) {
            fwrite(STDERR, "skip $file: ".$e->getMessage()."\n");
            $failed = true;
            continue;
        }
        $expected = $file.'.expected.json';
        if (file_put_contents($expected, json_encode(
            $result,
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
        )."\n") === false) {
            fwrite(STDERR, "write failed: $expected\n");
            $failed = true;
            continue;
        }
        if ($result['ok']) {
            $total_ok++;
            $per[$version]['ok'] = ($per[$version]['ok'] ?? 0) + 1;
        }
        else {
            $total_err++;
            $per[$version]['err'] = ($per[$version]['err'] ?? 0) + 1;
        }
    }
    foreach ($per as $version => $counts) {
        echo "$version: ok=".($counts['ok'] ?? 0).' err='.($counts['err'] ?? 0)."\n";
    }
    echo "total: $total_ok ok, $total_err err\n";
    exit($failed ? 1 : 0);
}

// Режим одного файла — код приложения из ТЗ без изменений.
$file = $argv[1] ?? '';
if ($file === '') {
    fwrite(STDERR, "usage: oracle.php <file> | oracle.php --corpus <dir>\n");
    exit(1);
}
$format = CImportReaderFactory::fileExt2ImportFormat(
    pathinfo($file, PATHINFO_EXTENSION));
try {
    $data = CImportReaderFactory::getReader($format)->read(file_get_contents($file));
    (new CImportValidator(new CImportValidatorFactory($format), $format))
        ->setStrict(true)->setPreview(true)->validate($data, '/');
    echo json_encode(['ok' => true]), "\n";
}
catch (Exception $e) {
    echo json_encode(['ok' => false, 'error' => $e->getMessage()]), "\n";
}
