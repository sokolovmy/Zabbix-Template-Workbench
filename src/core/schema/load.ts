/**
 * Схемы импорта по версиям. Читается только схема нужной версии, один раз на
 * процесс: ею пользуются правки, диагностика и дополнение.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Rule } from '../../contracts/diagnostics';

const cache = new Map<string, Rule>();

/** В пакете – минифицированные `dist/schemas` (их пишет `build:prod`). */
export function schemasDirOf(extensionPath: string): string {
  const packed = path.join(extensionPath, 'dist', 'schemas');
  return fs.existsSync(packed) ? packed : path.join(extensionPath, 'schemas');
}

export function readSchema(version: string, schemasDir: string): Rule {
  const file = path.join(schemasDir, `${version}.json`);
  let schema = cache.get(file);
  if (!schema) {
    schema = JSON.parse(fs.readFileSync(file, 'utf8')) as Rule;
    cache.set(file, schema);
  }
  return schema;
}
