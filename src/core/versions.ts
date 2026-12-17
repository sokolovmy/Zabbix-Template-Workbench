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
  const lines = text.split('\n');
  let inZabbixExport = false;
  for (const line of lines) {
    if (!inZabbixExport) {
      if (line.startsWith('zabbix_export:')) {
        inZabbixExport = true;
      }
      continue;
    }
    if (/^\S/.test(line)) break;
    const m = line.match(/^\s+version:\s*'?(\d+\.\d+)'?\s*$/);
    if (m) return m[1];
  }
  return null;
}

/** true ⇔ текст – zabbix_export с версией. */
export function isZabbixExport(text: string): boolean {
  return detectVersion(text) !== null;
}

/**
 * true ⇔ текст содержит верхнеуровневый ключ `zabbix_export:` (с версией или
 * без). Нужен гейту диагностики: файл без версии должен получить диагностику
 * «нет версии» (X1), а не молча проходить мимо провайдера.
 */
export function isZabbixExportFile(text: string): boolean {
  return detectVersion(text) !== null || /^zabbix_export:/m.test(text);
}

/** Диапазон ключа `zabbix_export` в тексте (null – ключа нет). */
export function zabbixExportKeyRange(text: string): { start: number; end: number } | null {
  const m = /^zabbix_export:/m.exec(text);
  if (!m || m.index === undefined) return null;
  return { start: m.index, end: m.index + 'zabbix_export'.length };
}

/**
 * Диапазон значения `version` внутри `zabbix_export` (null – не найдено);
 * тот же обход строк, что у `detectVersion`, поэтому совпадает по первой
 * найденной версии.
 */
export function versionRange(text: string): { start: number; end: number } | null {
  const lines = text.split('\n');
  let offset = 0;
  let inZabbixExport = false;
  for (const line of lines) {
    if (!inZabbixExport) {
      if (line.startsWith('zabbix_export:')) inZabbixExport = true;
      offset += line.length + 1;
      continue;
    }
    if (/^\S/.test(line)) break;
    const m = line.match(/^\s+version:\s*'?(\d+\.\d+)'?\s*$/);
    if (m && m.index !== undefined) {
      const valueStart = offset + m.index + m[0].indexOf(m[1]);
      return { start: valueStart, end: valueStart + m[1].length };
    }
    offset += line.length + 1;
  }
  return null;
}
