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

$version = '';
$functions = [];

function ser($v, $key, object $obj) {
    global $zbx, $version, $functions;

    if ($v instanceof Closure || (is_array($v) && count($v) == 2
            && isset($v[0], $v[1]) && $v[0] === $obj)) {
        $r = $v instanceof Closure
            ? new ReflectionFunction($v) : new ReflectionMethod($v[0], $v[1]);
        $src = implode('', array_slice(file($r->getFileName()),
            $r->getStartLine() - 1, $r->getEndLine() - $r->getStartLine() + 1));
        $name = $v instanceof Closure ? 'closure' : $v[1];
        $id = $name.'@'.substr(md5(preg_replace('/\s+/', '', $src)), 0, 8);
        if (!isset($functions[$id])) {
            $file = str_replace('\\', '/', $r->getFileName());
            if ($zbx !== '' && str_starts_with($file, $zbx.'/')) {
                $file = substr($file, strlen($zbx) + 1);
            }
            $functions[$id] = [
                'id' => $id,
                'version' => $version,
                'file' => $file,
                'lines' => [$r->getStartLine(), $r->getEndLine()],
                'source' => $src,
            ];
        }
        return ['$fn' => $id];
    }
    if (is_array($v)) {
        $out = [];
        foreach ($v as $k => $x) { $out[$k] = ser($x, $k, $obj); }
        return $key === 'in' ? (object) $out : $out;
    }
    return $v;
}

function put(string $path, string $data): void {
    if (file_put_contents($path, $data) === false) {
        throw new RuntimeException("write failed: $path");
    }
}

if (!is_dir($root.'/schemas') && !mkdir($root.'/schemas') && !is_dir($root.'/schemas')) {
    throw new RuntimeException("cannot create directory: $root/schemas");
}
foreach (['5.0','5.2','5.4','6.0','6.2','6.4','7.0','7.2','7.4','8.0','8.2'] as $version) {
    $class = 'C'.str_replace('.', '', $version).'ImportValidator';
    $obj = new $class('yaml');
    put("$root/schemas/$version.json", json_encode(
        ser($obj->getSchema(), '', $obj),
        JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    echo "$version: schema dumped\n";
}
ksort($functions);
put($root.'/schemas/functions.json', json_encode(
    (object) $functions,
    JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
echo 'functions.json: '.count($functions)." functions\n";
