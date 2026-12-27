<?php
// ZBX=<каталог с ui/ нужной версии> php test/golden/validate.php <file...>
require __DIR__.'/../../scripts/php/bootstrap.php';
if (!function_exists('zbx_is_int')) { require getenv('ZBX').'/ui/include/func.inc.php'; }
$bad = 0;
foreach (array_slice($argv, 1) as $file) {
    $format = CImportReaderFactory::fileExt2ImportFormat(pathinfo($file, PATHINFO_EXTENSION));
    try {
        $data = CImportReaderFactory::getReader($format)->read(file_get_contents($file));
        $factory = new CImportValidatorFactory($format);
        if (class_exists('CImportValidator')) {
            (new CImportValidator($factory, $format))->setStrict(true)->setPreview(true)->validate($data, '/');
        } else {
            (new CXmlValidator($factory, $format))->setStrict(true)->validate($data, '/');
        }
        echo "OK ", basename($file), "\n";
    } catch (Throwable $e) { echo "ERR ", basename($file), ": ", $e->getMessage(), "\n"; $bad++; }
}
exit($bad ? 1 : 0);
