/**
 * Импорт эталона в живой Zabbix и экспорт обратно: эталоном становится то, что
 * вернул Zabbix.
 *
 *   ZABBIX_URL=http://localhost:8080/api_jsonrpc.php npm run golden:roundtrip -- \
 *     test/golden/7.0/template.xml [куда-записать]
 *
 * База должна быть чистой: остатки прошлых импортов дают ложные конфликты.
 */
import fs from 'node:fs';

const url = process.env['ZABBIX_URL'] ?? 'http://localhost/api_jsonrpc.php';
const [source, target = source] = process.argv.slice(2);

const HOSTS = ['Golden template', 'Golden linked', 'Golden extra'];

async function main(file: string, out: string): Promise<void> {
  const text = fs.readFileSync(file, 'utf8');
  const format = file.endsWith('.xml') ? 'xml' : 'yaml';
  const match = /<version>([\d.]+)<\/version>|^ {2}version: '([\d.]+)'/m.exec(text);
  const version = Number(match?.[1] ?? match?.[2]);
  let auth = '';

  async function call<T>(method: string, params: unknown): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const body: Record<string, unknown> = { jsonrpc: '2.0', method, params, id: 1 };
    // С 6.4 токен передаётся заголовком (в 7.2 поле `auth` убрано).
    if (auth && version < 6.4) body['auth'] = auth;
    else if (auth) headers['Authorization'] = `Bearer ${auth}`;
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    const reply = (await response.json()) as {
      result: T;
      error?: { message: string; data?: string };
    };
    if (reply.error) throw new Error(`${method}: ${reply.error.data || reply.error.message}`);
    return reply.result;
  }

  auth = await call<string>('user.login', {
    [version < 6.4 ? 'user' : 'username']: process.env['ZABBIX_USER'] ?? 'Admin',
    password: process.env['ZABBIX_PASSWORD'] ?? 'zabbix',
  });

  const both = { createMissing: true, updateExisting: true };
  const create = { createMissing: true };
  const extra =
    version >= 6.2
      ? ['template_groups', 'host_groups', 'templateLinkage']
      : ['groups', 'templateLinkage', ...(version < 5.4 ? ['applications'] : [])];
  const rules = Object.fromEntries([
    ...['templates', 'items', 'discoveryRules', 'triggers', 'valueMaps'].map((k) => [k, both]),
    ...extra.map((k) => [k, create]),
  ]);
  await call('configuration.import', { format, source: text, rules });

  const found = await call<{ templateid: string }[]>('template.get', {
    filter: { host: HOSTS },
    output: ['templateid'],
  });
  const exported = await call<string>('configuration.export', {
    format,
    options: { templates: found.map((t) => t.templateid) },
  });
  // API отдаёт XML одной строкой – раскладываем по строкам, как в выгрузке из UI.
  fs.writeFileSync(out, format === 'xml' ? indent(exported) : exported);
  console.log(`OK: imported and exported ${file}`);
}

/** Отступы XML: значения тегов (и их переводы строк) не меняются. */
function indent(xml: string): string {
  let depth = 0;
  const tokens = xml.trim().match(/<\?[^>]*\?>|<[^>]+\/>|<[^/>]+>[^<]*<\/[^>]+>|<[^>]+>/g) ?? [];
  return tokens
    .map((token) => {
      if (token.startsWith('</')) depth -= 1;
      const line = '    '.repeat(depth) + token;
      if (/^<[^/?][^>]*>$/.test(token) && !token.endsWith('/>')) depth += 1;
      return `${line}\n`;
    })
    .join('');
}

if (!source || !target) {
  console.error('Использование: roundtrip.ts <эталон> [куда-записать]');
  process.exit(2);
}
main(source, target).catch((error: unknown) => {
  console.error(`ERROR ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
