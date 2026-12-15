/**
 * S2: проверка UUID – порт `validateUuid` (UUIDv4) и проверки уникальности
 * (`validateObjectsUniqueness`) из `CApiInputValidator.php` (коммит
 * `zabbix.lock`).
 *
 * Формат UUIDv4: 32 шестнадцатеричных символа без дефисов, версия 4
 * (символ 12 – «4»), вариант 10xx (символ 16 – «8…b»). UUIDv7
 * (`CUuidV7Validator`, 36 символов с дефисами) в экспортах шаблонов не
 * встречается – все `uuid` полей имеют формат v4.
 */
import type { Diagnostic } from '../../../docs/contracts/diagnostics';
import type { UuidEntry } from './types';

export interface UuidFormatResult {
  ok: boolean;
  /** Внутреннее сообщение (без обёртки `Invalid parameter "…": …`). */
  error?: string;
}

/** Порт `validateUuid`: UUIDv4 (32 hex, version 4, variant 10xx). */
export function validateUuidFormat(value: string): UuidFormatResult {
  if (value.length === 0) {
    return { ok: false, error: 'cannot be empty' };
  }
  if (value.length !== 32) {
    return { ok: false, error: 'must be 32 characters long' };
  }
  if (!/^[0-9a-fA-F]+$/.test(value)) {
    return { ok: false, error: 'UUIDv4 is expected' };
  }
  // binary[6] – байт версии (символы 12-13), binary[8] – байт варианта (16-17)
  const version = value[12].toLowerCase();
  const variant = value[16].toLowerCase();
  if (version !== '4' || variant < '8' || variant > 'b') {
    return { ok: false, error: 'UUIDv4 is expected' };
  }
  return { ok: true };
}

/**
 * Проверить собранные поля `uuid`: формат – ошибка `uuid-format`, повтор в
 * пределах namespace (item/trigger/graph/…) – ошибка `uuid-duplicate`.
 */
export function checkUuids(entries: UuidEntry[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    const format = validateUuidFormat(entry.uuid);
    if (!format.ok) {
      diagnostics.push({
        code: 'uuid-format',
        severity: 'error',
        message: `Invalid parameter "${entry.path}": ${format.error}.`,
        path: entry.path,
        tag: null,
        range: entry.range,
      });
    }

    const key = `${entry.namespace}:${entry.uuid.toLowerCase()}`;
    if (seen.has(key)) {
      diagnostics.push({
        code: 'uuid-duplicate',
        severity: 'error',
        message: `Invalid parameter "${entry.path}": value (uuid)=(${entry.uuid}) already exists.`,
        path: entry.path,
        tag: null,
        range: entry.range,
      });
    } else {
      seen.add(key);
    }
  }

  return diagnostics;
}
