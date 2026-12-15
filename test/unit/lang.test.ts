/**
 * S1: юнит-тесты парсеров `core/lang` – ключи айтемов, выражения (новый и
 * старый синтаксис), формулы, макросы. Ожидаемые результаты выведены из PHP
 * -кода Zabbix (коммит `zabbix.lock`); см. комментарии в портах.
 */
import { describe, expect, it } from 'vitest';
import type { LangRange } from '../../docs/contracts/lang';
import {
  parseExpression,
  parseItemKey,
  parseLegacyExpression,
  parseLldMacro,
  parseUserMacro,
  scanMacros,
} from '../../src/core/lang';

function text(source: string, range: LangRange): string {
  return source.slice(range.start, range.end);
}

describe('parseItemKey', () => {
  it('ключ без параметров', () => {
    const r = parseItemKey('agent.hostname');
    expect(r.errors).toEqual([]);
    expect(r.key).toBe('agent.hostname');
    expect(r.keyRange).toEqual({ start: 0, end: 14 });
    expect(r.parameters).toEqual([]);
    expect(r.range).toEqual({ start: 0, end: 14 });
  });

  it('ключ с параметрами', () => {
    const r = parseItemKey('system.cpu.load[all,avg1]');
    expect(r.errors).toEqual([]);
    expect(r.key).toBe('system.cpu.load');
    expect(r.parameters).toHaveLength(1);
    const block = r.parameters[0];
    expect(block.type).toBe('array');
    expect(block.raw).toBe('[all,avg1]');
    expect(block.value).toBe('all,avg1');
    expect(block.parameters?.map((p) => p.value)).toEqual(['all', 'avg1']);
  });

  it('пустые параметры', () => {
    const r = parseItemKey('proc.num[,,run]');
    expect(r.errors).toEqual([]);
    expect(r.parameters[0].parameters?.map((p) => p.value)).toEqual(['', '', 'run']);
  });

  it('пробел после запятой', () => {
    const r = parseItemKey('key[1, 2]');
    expect(r.errors).toEqual([]);
    expect(r.parameters[0].parameters?.map((p) => p.value)).toEqual(['1', '2']);
  });

  it('кавычкованный параметр с запятой', () => {
    const r = parseItemKey('key["a,b"]');
    expect(r.errors).toEqual([]);
    const param = r.parameters[0].parameters?.[0];
    expect(param?.type).toBe('quoted');
    expect(param?.raw).toBe('"a,b"');
    expect(param?.value).toBe('a,b');
  });

  it('вложенный массив', () => {
    const r = parseItemKey('key[[a],b]');
    expect(r.errors).toEqual([]);
    const block = r.parameters[0];
    expect(block.parameters).toHaveLength(2);
    expect(block.parameters?.[0].type).toBe('array');
    expect(block.parameters?.[0].parameters?.[0].value).toBe('a');
    expect(block.parameters?.[1].value).toBe('b');
  });

  it('LLD-макрос в параметре', () => {
    const r = parseItemKey('vfs.file.exists[{#DEVNAME}]');
    expect(r.errors).toEqual([]);
    expect(r.parameters[0].parameters?.[0].value).toBe('{#DEVNAME}');
  });

  it('пустой ключ', () => {
    const r = parseItemKey('');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('empty');
    expect(r.errors[0].message).toBe('key is empty');
  });

  it('незакрытые параметры', () => {
    const r = parseItemKey('key[');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unexpected-end');
    expect(r.errors[0].message).toBe('unexpected end of key');
    expect(r.key).toBe('key');
    expect(r.parameters).toEqual([]);
  });

  it('хвостовой мусор', () => {
    const r = parseItemKey('key[1]x');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unexpected-token');
    expect(r.errors[0].message).toBe('incorrect syntax near "x"');
    expect(r.range).toEqual({ start: 0, end: 6 });
  });

  it('старые simple checks', () => {
    const r = parseItemKey('ftp,{$PORT}', { simpleChecks: true });
    expect(r.errors).toEqual([]);
    expect(r.key).toBe('ftp,{$PORT}');
    expect(r.range).toEqual({ start: 0, end: 11 });
  });

  it('диапазоны параметров', () => {
    const source = 'key[abc,"de"]';
    const r = parseItemKey(source);
    expect(r.errors).toEqual([]);
    const params = r.parameters[0].parameters ?? [];
    expect(text(source, params[0].range)).toBe('abc');
    expect(text(source, params[1].range)).toBe('"de"');
  });
});

describe('макросы', () => {
  it('{$MACRO}', () => {
    const m = parseUserMacro('{$MACRO}');
    expect(m).not.toBeNull();
    expect(m?.kind).toBe('user');
    expect(m?.name).toBe('MACRO');
    expect(m?.context).toBeNull();
    expect(m?.function).toBeNull();
    expect(m?.match).toBe('{$MACRO}');
  });

  it('{$MACRO:контекст}', () => {
    const m = parseUserMacro('{$MACRO:agent poller}');
    expect(m?.context).toBe('agent poller');
  });

  it('{$MACRO:"a}b"} – кавычкованный контекст', () => {
    const m = parseUserMacro('{$MACRO:"a}b"}');
    expect(m?.context).toBe('a}b');
  });

  it('{$MACRO:"a\\"b"} – экранированная кавычка', () => {
    const m = parseUserMacro('{$MACRO:"a\\"b"}');
    expect(m?.context).toBe('a"b');
  });

  it('{$MACRO:regex:…}', () => {
    const m = parseUserMacro('{$MACRO:regex:\\d+}', 0, { allowRegex: true });
    expect(m?.regex).toBe('\\d+');
    expect(m?.context).toBeNull();
  });

  it('без allowRegex префикс regex: – часть контекста', () => {
    const m = parseUserMacro('{$MACRO:regex:\\d+}');
    expect(m?.context).toBe('regex:\\d+');
    expect(m?.regex).toBeNull();
  });

  it('{#LLD}', () => {
    const m = parseLldMacro('{#LLD_CONTEXT}');
    expect(m?.kind).toBe('lld');
    expect(m?.name).toBe('LLD_CONTEXT');
  });

  it('битые макросы', () => {
    expect(parseUserMacro('{$MACRO')).toBeNull();
    expect(parseUserMacro('{}')).toBeNull();
    expect(parseLldMacro('{#')).toBeNull();
    expect(parseLldMacro('{X}')).toBeNull();
  });

  it('функциональный макрос {$MACRO}.avg(1)', () => {
    const m = scanMacros('{{$MACRO}.avg(1)}')[0];
    expect(m?.name).toBe('MACRO');
    expect(m?.function?.name).toBe('avg');
    expect(m?.function?.parameters.map((p) => p.value)).toEqual(['1']);
    expect(m?.match).toBe('{{$MACRO}.avg(1)}');
  });

  it('{{#LLD}.first()}', () => {
    const m = scanMacros('{{#LLD}.first()}')[0];
    expect(m?.kind).toBe('lld');
    expect(m?.name).toBe('LLD');
    expect(m?.function?.name).toBe('first');
  });

  it('scanMacros в тексте', () => {
    const found = scanMacros('text {$A} more {#B} end {$C:ctx} tail');
    expect(found.map((m) => m.name)).toEqual(['A', 'B', 'C']);
    expect(found[2].context).toBe('ctx');
  });

  it('scanMacros пропускает не-макросы', () => {
    expect(scanMacros('{HOST.NAME} {1} {$OK}')).toHaveLength(1);
  });
});

describe('parseExpression – новый синтаксис', () => {
  it('простое выражение last(/host/key)=1', () => {
    const source = 'last(/Zabbix server/agent.ping)=1';
    const r = parseExpression(source, { usermacros: true });
    expect(r.errors).toEqual([]);
    expect(r.tokens.map((t) => t.kind)).toEqual(['hist_function', 'operator', 'number']);

    const hist = r.tokens[0];
    expect(hist.match).toBe('last(/Zabbix server/agent.ping)');
    const data = hist.data;
    expect(data?.type).toBe('hist_function');
    if (data?.type !== 'hist_function') return;
    expect(data.name).toBe('last');
    const query = data.parameters[0].query;
    expect(query?.host).toBe('Zabbix server');
    expect(query?.item).toBe('agent.ping');
    expect(text(source, query?.hostRange ?? { start: 0, end: 0 })).toBe('Zabbix server');
    expect(text(source, query?.itemRange ?? { start: 0, end: 0 })).toBe('agent.ping');

    expect(r.tokens[1].match).toBe('=');
    const num = r.tokens[2].data;
    expect(num?.type).toBe('number');
    if (num?.type === 'number') {
      expect(num.value).toBe(1);
      expect(num.suffix).toBeNull();
    }
  });

  it('период с сдвигом времени', () => {
    const r = parseExpression('last(/h/k,1h:now/h)');
    expect(r.errors).toEqual([]);
    const data = r.tokens[0].data;
    if (data?.type !== 'hist_function') throw new Error('hist');
    const period = data.parameters[1].period;
    expect(period?.secNum).toBe('1h');
    expect(period?.timeShift).toBe('now/h');
  });

  it('пустой и unquoted параметры', () => {
    const source = 'count(/h/k["{#NAME}"],2m,,2)>=2';
    const r = parseExpression(source, { usermacros: true, lldmacros: true });
    expect(r.errors).toEqual([]);
    const data = r.tokens[0].data;
    if (data?.type !== 'hist_function') throw new Error('hist');
    expect(data.parameters.map((p) => p.type)).toEqual(['query', 'period', 'empty', 'unquoted']);
    const query = data.parameters[0].query;
    expect(query?.item).toBe('k["{#NAME}"]');
    const itemKey = parseItemKey(query?.item ?? '');
    expect(itemKey.parameters[0].parameters?.[0].value).toBe('{#NAME}');
  });

  it('логические операторы, скобки и math-функция', () => {
    const r = parseExpression('last(/h/k,#1)<>last(/h/k,#2) and length(last(/h/k))>0');
    expect(r.errors).toEqual([]);
    expect(r.tokens.map((t) => t.kind)).toEqual([
      'hist_function',
      'operator',
      'hist_function',
      'operator',
      'math_function',
      'operator',
      'number',
    ]);
    const math = r.tokens[4].data;
    if (math?.type !== 'math_function') throw new Error('math');
    expect(math.name).toBe('length');
    expect(math.parameters).toHaveLength(1);
    expect(math.parameters[0].tokens.map((t) => t.kind)).toEqual(['hist_function']);
    expect(r.tokens[2].match).toBe('last(/h/k,#2)');
  });

  it('user macro с контекстом', () => {
    const r = parseExpression('avg(/h/k,10m)>{$MACRO:"ctx"}', { usermacros: true });
    expect(r.errors).toEqual([]);
    const macro = r.tokens[2].data;
    expect(macro?.type).toBe('user_macro');
    if (macro?.type !== 'user_macro') return;
    expect(macro.name).toBe('MACRO');
    expect(macro.context).toBe('ctx');
  });

  it('LLD-макрос как константа', () => {
    const r = parseExpression('{#LLD}=1', { lldmacros: true });
    expect(r.errors).toEqual([]);
    expect(r.tokens[0].kind).toBe('lld_macro');
  });

  it('{TRIGGER.VALUE}', () => {
    const r = parseExpression('{TRIGGER.VALUE}=1');
    expect(r.errors).toEqual([]);
    const data = r.tokens[0].data;
    expect(data?.type).toBe('macro');
    if (data?.type !== 'macro') return;
    expect(data.macro).toBe('TRIGGER.VALUE');
  });

  it('{TRIGGER.VALUE} запрещён в формуле', () => {
    const r = parseExpression('{TRIGGER.VALUE}=1', { calculated: true });
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('collapsed expression {439}', () => {
    const r = parseExpression('{439}>{$MAX}', {
      collapsedExpression: true,
      usermacros: true,
    });
    expect(r.errors).toEqual([]);
    expect(r.tokens[0].kind).toBe('functionid_macro');
    const data = r.tokens[0].data;
    if (data?.type !== 'functionid_macro') return;
    expect(data.id).toBe('439');
  });

  it('{439} вне collapsed-режима – ошибка', () => {
    const r = parseExpression('{439}>0');
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('macrosN со ссылкой', () => {
    const r = parseExpression('{HOST.NAME3}>0', { macrosN: ['{HOST.NAME}'] });
    expect(r.errors).toEqual([]);
    const data = r.tokens[0].data;
    if (data?.type !== 'macro') return;
    expect(data.macro).toBe('HOST.NAME');
    expect(data.reference).toBe(3);
  });

  it('формула с пустым хостом и LLD-макросом', () => {
    const source = '(last(//vfs.dev.read.rate[{#DEVNAME}])+1)*2';
    const r = parseExpression(source, {
      usermacros: true,
      lldmacros: true,
      calculated: true,
      hostMacro: true,
      emptyHost: true,
    });
    expect(r.errors).toEqual([]);
    // ( last(//…) + 1 ) * 2
    expect(r.tokens.map((t) => t.kind)).toEqual([
      'open_brace',
      'hist_function',
      'operator',
      'number',
      'close_brace',
      'operator',
      'number',
    ]);
    const hist = r.tokens[1].data;
    if (hist?.type !== 'hist_function') return;
    const query = hist.parameters[0].query;
    expect(query?.host).toBe('');
    expect(query?.hostRange).toBeNull();
    expect(query?.item).toBe('vfs.dev.read.rate[{#DEVNAME}]');
  });

  it('{HOST.HOST} как хост', () => {
    const r = parseExpression('last(/{HOST.HOST}/key)', { hostMacro: true });
    expect(r.errors).toEqual([]);
    const hist = r.tokens[0].data;
    if (hist?.type !== 'hist_function') return;
    expect(hist.parameters[0].query?.host).toBe('{HOST.HOST}');
  });

  it('фильтр формулы ?[tag = "…"]', () => {
    const r = parseExpression('last(//key?[tag = "value" and group = "g"])', {
      calculated: true,
      emptyHost: true,
    });
    expect(r.errors).toEqual([]);
    const hist = r.tokens[0].data;
    if (hist?.type !== 'hist_function') return;
    const filter = hist.parameters[0].query?.filter;
    expect(filter).not.toBeNull();
    expect(filter?.tokens.map((t) => t.type)).toEqual([
      'keyword',
      'operator',
      'string',
      'operator',
      'keyword',
      'operator',
      'string',
    ]);
    expect(filter?.range).toEqual({ start: 10, end: 42 });
  });

  it('фильтр только в calculated-режиме', () => {
    const r = parseExpression('last(/h/key?[tag = "value"])');
    // вне calculated фильтр – часть ключа айтема или мусор; выражение не принимается
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('math-функции: вложенность и пустые параметры', () => {
    const r = parseExpression('avg(max(1,2),3)');
    expect(r.errors).toEqual([]);
    const math = r.tokens[0].data;
    if (math?.type !== 'math_function') return;
    expect(math.name).toBe('avg');
    expect(math.parameters).toHaveLength(2);
    expect(math.parameters[0].tokens.map((t) => t.kind)).toEqual(['math_function']);

    const empty = parseExpression('avg()');
    expect(empty.errors).toEqual([]);
    const emptyData = empty.tokens[0].data;
    if (emptyData?.type !== 'math_function') return;
    expect(emptyData.parameters).toHaveLength(0);
  });

  it('avg(1,) – лишняя запятая отклоняется', () => {
    const r = parseExpression('avg(1,)');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unexpected-token');
    expect(r.errors[0].range.start).toBe(0);
  });

  it('унарный минус и not', () => {
    const minus = parseExpression('-1');
    expect(minus.errors).toEqual([]);
    expect(minus.tokens.map((t) => t.kind)).toEqual(['operator', 'number']);

    const not = parseExpression('not last(/h/k)=1');
    expect(not.errors).toEqual([]);
    expect(not.tokens[0].match).toBe('not');
  });

  it('числа с суффиксами и экспонентой', () => {
    const r = parseExpression('10K>1e3');
    expect(r.errors).toEqual([]);
    const first = r.tokens[0].data;
    if (first?.type !== 'number') return;
    expect(first.value).toBe(10 * 1024);
    expect(first.suffix).toBe('K');
    const second = r.tokens[2].data;
    if (second?.type !== 'number') return;
    expect(second.value).toBe(1000);
  });

  it('переполнение числа отклоняется', () => {
    const r = parseExpression('1e999');
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('завершающие пробелы входят в диапазон', () => {
    const r = parseExpression('1  ');
    expect(r.errors).toEqual([]);
    expect(r.range).toEqual({ start: 0, end: 3 });
  });
});

describe('parseExpression – восстановление после ошибок', () => {
  it('битый токен после оператора', () => {
    const r = parseExpression('1 + @');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unexpected-token');
    expect(r.errors[0].range.start).toBe(4);
    expect(r.tokens.map((t) => t.kind)).toEqual(['number', 'operator']);
  });

  it('незакрытая скобка', () => {
    const r = parseExpression('(1 + 2');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unbalanced-level');
    expect(r.errors[0].range.start).toBe(0);
  });

  it('лишняя скобка', () => {
    const r = parseExpression('last(/h/k))');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unexpected-token');
    expect(r.errors[0].range.start).toBe(10);
  });

  it('пустой ввод', () => {
    for (const input of ['', '   ']) {
      const r = parseExpression(input);
      expect(r.errors).toHaveLength(1);
      expect(r.errors[0].code).toBe('empty');
    }
  });

  it('только оператор', () => {
    const r = parseExpression('-');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('empty');
  });

  it('битая history-функция пропускается целиком', () => {
    const r = parseExpression('last(/h/k, @) and 1=1');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].range.start).toBe(0);
    // после восстановления разбор продолжается: and 1=1 разобраны
    expect(r.tokens.map((t) => t.kind)).toContain('operator');
    expect(r.tokens.map((t) => t.kind)).toContain('number');
  });

  it('битый макрос пропускается целиком', () => {
    const r = parseExpression('{$BROKEN!} and 1=1', { usermacros: true });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].range.start).toBe(0);
    expect(r.tokens.map((t) => t.kind)).toEqual(['operator', 'number', 'operator', 'number']);
  });

  it('незакрытая строка проглатывает остаток', () => {
    const r = parseExpression('"abc and 1=1');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].range.start).toBe(0);
    expect(r.tokens).toHaveLength(0);
  });

  it('выражение без констант', () => {
    const r = parseExpression('and 1');
    expect(r.errors.length).toBeGreaterThan(0);
  });
});

describe('parseLegacyExpression – старый синтаксис', () => {
  it('{host:key.func()}=1', () => {
    const source = '{Zabbix server:agent.ping.last(0)}=1';
    const r = parseLegacyExpression(source);
    expect(r.errors).toEqual([]);
    expect(r.tokens.map((t) => t.kind)).toEqual(['function_macro', 'operator', 'number']);

    const data = r.tokens[0].data;
    if (data?.type !== 'function_macro') return;
    expect(data.host).toBe('Zabbix server');
    expect(data.item).toBe('agent.ping');
    expect(data.functionName).toBe('last');
    expect(data.function).toBe('last(0)');
    expect(data.parameters.map((p) => p.value)).toEqual(['0']);
    expect(text(source, data.hostRange ?? { start: 0, end: 0 })).toBe('Zabbix server');
    expect(text(source, data.itemRange)).toBe('agent.ping');
    expect(text(source, data.functionRange)).toBe('last(0)');
  });

  it('ключ с параметрами в макросе функции', () => {
    const source = '{Template App Zabbix Agent:zabbix[host,agent,available].last()}>0';
    const r = parseLegacyExpression(source);
    expect(r.errors).toEqual([]);
    const data = r.tokens[0].data;
    if (data?.type !== 'function_macro') return;
    expect(data.host).toBe('Template App Zabbix Agent');
    expect(data.item).toBe('zabbix[host,agent,available]');
    expect(data.functionName).toBe('last');
    expect(text(source, data.itemRange)).toBe('zabbix[host,agent,available]');
  });

  it('{TRIGGER.VALUE}={$TRIGGER.VALUE}', () => {
    const r = parseLegacyExpression('{TRIGGER.VALUE}={$TRIGGER.VALUE}');
    expect(r.errors).toEqual([]);
    expect(r.tokens[0].kind).toBe('macro');
    expect(r.tokens[2].kind).toBe('user_macro');
  });

  it('LLD-макрос (по умолчанию разрешён)', () => {
    const r = parseLegacyExpression('{host:key.last()}>{#THRESH}');
    expect(r.errors).toEqual([]);
    expect(r.tokens[2].kind).toBe('lld_macro');
  });

  it('LLD-макросы отключаются', () => {
    const r = parseLegacyExpression('{host:key.last()}>{#THRESH}', { lldmacros: false });
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('откат к последней точке: agent.ping.last(0)', () => {
    const r = parseLegacyExpression('{host:agent.ping.last(0)}');
    expect(r.errors).toEqual([]);
    const data = r.tokens[0].data;
    if (data?.type !== 'function_macro') return;
    expect(data.item).toBe('agent.ping');
    expect(data.functionName).toBe('last');
  });

  it('старая формула вычисляемого айтема', () => {
    const r = parseLegacyExpression('last(Zabbix server:system.cpu.load)>3', {
      calculated: true,
      allowFuncOnly: true,
    });
    expect(r.errors).toEqual([]);
    expect(r.tokens[0].kind).toBe('function');
    const data = r.tokens[0].data;
    if (data?.type !== 'function') return;
    expect(data.functionName).toBe('last');
    expect(data.parameters.map((p) => p.value)).toEqual(['Zabbix server:system.cpu.load']);
  });

  it('func only {date()}', () => {
    const r = parseLegacyExpression('{date()}>0', { allowFuncOnly: true });
    expect(r.errors).toEqual([]);
    expect(r.tokens[0].kind).toBe('function_macro');
    const data = r.tokens[0].data;
    if (data?.type !== 'function_macro') return;
    expect(data.host).toBe('');
    expect(data.item).toBe('');
    expect(data.functionName).toBe('date');
  });

  it('func only выключен по умолчанию', () => {
    const r = parseLegacyExpression('{date()}>0');
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('пустой ввод', () => {
    const r = parseLegacyExpression('');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('empty');
    expect(r.errors[0].message).toBe('Incorrect trigger expression.');
  });

  it('формула: сообщение про calculated item formula', () => {
    const r = parseLegacyExpression('', { calculated: true });
    expect(r.errors[0].message).toBe('incorrect calculated item formula');
  });

  it('битый токен в конце', () => {
    const r = parseLegacyExpression('{host:key.last()}>@');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unexpected-token');
    expect(r.errors[0].range.start).toBe(18);
  });

  it('незакрытая скобка', () => {
    const r = parseLegacyExpression('(1 + 2');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unbalanced-level');
  });

  it('выражение обрывается на операторе', () => {
    const r = parseLegacyExpression('1 +');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unexpected-end');
  });

  it('незакрытый макрос функции', () => {
    const r = parseLegacyExpression('{host:key.last()');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('unexpected-token');
    expect(r.errors[0].range.start).toBe(0);
  });

  it('logические операторы и not', () => {
    const r = parseLegacyExpression(
      '{host:key.last()}>0 and {host2:key2.last()}<10 or not {host3:key3.last()}=1',
    );
    expect(r.errors).toEqual([]);
    expect(r.tokens.filter((t) => t.kind === 'function_macro')).toHaveLength(3);
    expect(r.tokens.some((t) => t.match === 'not')).toBe(true);
  });

  it('макрос как имя хоста (hostMacro)', () => {
    const r = parseLegacyExpression('{{HOST.HOST}:agent.ping.last()}>0', {
      hostMacro: ['{HOST.HOST}'],
    });
    expect(r.errors).toEqual([]);
    const data = r.tokens[0].data;
    if (data?.type !== 'function_macro') return;
    expect(data.host).toBe('{HOST.HOST}');
    expect(data.item).toBe('agent.ping');
  });
});

describe('параметры history-функций', () => {
  it('одиночный обратный слэш в кавычках (escapeBackslashes по умолчанию)', () => {
    const r = parseExpression('last(/h/k,"a\\b")');
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('escapeBackslashes: false – слэш без экранирования', () => {
    const r = parseExpression('last(/h/k,"a\\b")', { escapeBackslashes: false });
    expect(r.errors).toEqual([]);
    const hist = r.tokens[0].data;
    if (hist?.type !== 'hist_function') return;
    expect(hist.parameters[1].match).toBe('"a\\b"');
  });

  it('экранированные кавычки и слэши', () => {
    const r = parseExpression('last(/h/k,"a\\"b\\\\c")');
    expect(r.errors).toEqual([]);
    const hist = r.tokens[0].data;
    if (hist?.type !== 'hist_function') return;
    expect(hist.parameters[1].match).toBe('"a\\"b\\\\c"');
  });
});
