<?php
/** Типизированное JSON-представление PHP-данных для золотых файлов P1. */
function yenc($v): array {
    if (is_array($v)) {
        if (array_is_list($v)) {
            return ['t' => 'arr', 'v' => array_map('yenc', $v)];
        }
        $out = [];
        foreach ($v as $k => $x) {
            $key = is_int($k) ? ['t' => 'i', 'v' => $k] : ['t' => 's', 'v' => $k];
            $out[] = [$key, yenc($x)];
        }
        return ['t' => 'obj', 'v' => $out];
    }
    if (is_string($v)) return ['t' => 's', 'v' => $v];
    if (is_int($v)) return ['t' => 'i', 'v' => $v];
    if (is_float($v)) {
        if (is_nan($v)) return ['t' => 'd', 'v' => 'NAN'];
        if (!is_finite($v)) return ['t' => 'd', 'v' => $v > 0 ? 'INF' : '-INF'];
        return ['t' => 'd', 'v' => $v];
    }
    if (is_bool($v)) return ['t' => 'b', 'v' => $v];
    if ($v === null) return ['t' => 'n'];
    return ['t' => 'err', 'v' => get_debug_type($v)];
}
