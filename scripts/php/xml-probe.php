<?php
/**
 * P2: дифференциальный набор XML-кейсов. Записывает test/fixtures/xml-probe.json:
 * [{c: <xml>, ok, d|e}] – эталон CXmlImportReader::read(); тест
 * test/unit/xml-probe.test.ts сверяет с ним TS-парсер. Для ошибочных кейсов
 * достаточно errors.length > 0 у парсера (текст libxml не воспроизводится).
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
    fwrite(STDERR, "ZBX checkout ".($head === '' ? 'unreadable' : $lock)." != zabbix.lock $lock; run: git -C $zbx checkout $lock\n");
    exit(1);
}

require __DIR__.'/bootstrap.php';
require __DIR__.'/class-enc.php';

$cases = [
  // базовые теги
  '<a>1</a>', '<a></a>', '<a/>', '<a>5</a>', '<a>true</a>', '<a>null</a>', '<a> </a>',
  '<a>  spaced  </a>', '<a>A</a>',
  // вложенность
  '<a><b>1</b></a>', '<a><b><c>1</c></b></a>', '<a><b/></a>', '<a><b></b></a>',
  // повторные теги (суффиксы)
  '<a><b>1</b><b>2</b></a>',
  '<a><b>1</b><b>2</b><b>3</b></a>',
  '<a><b>1</b><c>2</c><b>3</b></a>',
  '<a><x>2</x><x>3</x><x>4</x></a>',
  '<a><A>1</A><a>2</a></a>',
  // атрибуты как дочерние узлы
  '<a x="1"/>', '<a x="1"></a>', '<a x="1"><b>2</b></a>',
  '<a x="1" y="2"><b>3</b></a>', '<a b="1"><c d="2"/></a>',
  "<a x='5'>1</a>",
  '<ns:a xmlns:ns="http://x"><ns:b>1</ns:b></ns:a>',
  '<a x="1"><x>2</x></a>',
  '<a><x>2</x><x><y>3</y></x></a>',
  // текст: сущности, CDATA, пробелы
  '<a>&amp;&lt;&gt;&quot;&apos;</a>', '<a>&#65;&#x42;</a>', '<a>&#32;</a>',
  '<a><![CDATA[<not>tag]]></a>', '<a><![CDATA[ ]]></a>', '<a><b>1</b> </a>',
  '<a><b>1</b><!-- c --></a>', '<a><!-- c --><b>1</b></a>',
  '<a>x<!-- c -->y</a>', '<a>head<![CDATA[mid]]></a>', '<a><![CDATA[a]]>tail</a>',
  // объявление, DOCTYPE, комментарии, PI
  '<?xml version="1.0" encoding="UTF-8"?>'."\n".'<zabbix_export><version>6.0</version></zabbix_export>',
  '<!DOCTYPE a><a>1</a>',
  "<a>1</a>\n<!-- end -->",
  "\n<a>1</a>  \n",
  "\u{feff}<a>1</a>",
  '<a
 x="1"
 y="2"><b>3</b></a>',
  // реальный фрагмент шаблона
  '<zabbix_export><version>6.0</version><templates><template><uuid>abc</uuid><template>T1</template><name>T1</name></template><template><uuid>def</uuid><template>T2</template></template></templates></zabbix_export>',
];

$errorCases = [
  '', '   ', '<a', '<a>1</a', '<a></b>', '<a>1</a><b>2</b>', 'text<a>1</a>',
  '<a>1</a></a>', '</a>', '<a x="1">text</a>', '<a><b x="1">1</b></a>',
  '<a>1<b>2</b></a>', '<a><b>1</b>text</a>', '<a>text<b>1</b></a>',
  '<a x="1" x="2">3</a>', '<a>&unknown;</a>', '<a>pre&unknown;post</a>',
  '<a>1</a></a><c/>', '<a><b>1</b></a><!-- c --><c/>', '<a><![CDATA[unclosed',
  '<a "b">1</a>', '<a x=1>1</a>', '<a x="1>1</a>', '<a><b>1</b></a><b/>',
  '<a>&#xZZ;</a>', '<a>1</a>&#32;',
];

$reader = new CXmlImportReader();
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
    $root.'/test/fixtures/xml-probe.json',
    json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT)."\n"
);
$ok = count(array_filter($out, fn($x) => $x['ok']));
fwrite(STDOUT, "xml-probe: ".count($out)." cases, $ok ok, ".(count($out) - $ok)." errors\n");