export const SUPPORTED_VERSIONS = [
  '5.0',
  '5.2',
  '5.4',
  '6.0',
  '6.2',
  '6.4',
  '7.0',
  '7.2',
  '7.4',
  '8.0',
  '8.2',
] as const;

export type ZabbixVersion = (typeof SUPPORTED_VERSIONS)[number];

export function isSupportedVersion(version: string): version is ZabbixVersion {
  return (SUPPORTED_VERSIONS as readonly string[]).includes(version);
}

/**
 * Версия Zabbix из текста: `zabbix_export:` → `version:` (первая строка с
 * версией внутри блока). Не zabbix_export или нет версии – null.
 */
export function detectVersion(text: string): string | null {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let inZabbixExport = false;
  for (const line of lines) {
    if (!inZabbixExport) {
      if (/^zabbix_export\s*:/.test(line)) {
        inZabbixExport = true;
      }
      continue;
    }
    if (/^\S/.test(line)) break;
    const m = line.match(/^\s+version\s*:\s*(['"]?)(\d+\.\d+)\1\s*(#.*)?$/);
    if (m) return m[2];
  }
  return null;
}

/** true ⇔ текст – zabbix_export с версией. */
export function isZabbixExport(text: string): boolean {
  return detectVersion(text) !== null;
}
