<?php
$ui = rtrim(getenv('ZBX'), '/').'/ui';
// _() уже объявлена, если включён gettext
if (!function_exists('_')) { function _($s) { return $s; } }
function _s($s, ...$a) { return vsprintf($s, $a); }
require $ui.'/vendor/autoload.php';
require $ui.'/include/defines.inc.php';
spl_autoload_register(function ($class) use ($ui) {
    static $map = null;
    if ($map === null) {
        $files = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($ui.'/include/classes'));
        foreach ($files as $f) {
            if ($f->getExtension() === 'php') {
                $map[$f->getBasename('.php')] = $f->getPathname();
            }
        }
    }
    if (isset($map[$class])) { require $map[$class]; }
});
