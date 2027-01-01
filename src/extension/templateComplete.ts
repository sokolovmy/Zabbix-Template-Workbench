/** Подсказки в файле шаблона (YAML, XML, JSON): `key`, `master_item.key`, `units`. */
import { templateHosts } from '../core/complete/hosts';
import { suggest, userMacros } from '../core/complete/suggest';
import { macrosAt } from '../core/complete/scope';
import { ITEM_KEYS, UNITS } from '../core/complete/values';
import { locateObjects, valueAtPath } from '../core/form/locate';

export interface TemplateValues {
  /** Уже набранная часть значения – её заменяет подсказка. */
  typed: string;
  values: string[];
}

const FIELD: Record<string, RegExp> = {
  yaml: /^\s*(?:- )?(key|units):\s*['"]?([^'"]*)$/,
  xml: /<(key|units)>([^<]*)$/,
  json: /"(key|units)"\s*:\s*"((?:\\.|[^"\\])*)$/,
};
const EXPRESSION: Record<string, RegExp> = {
  yaml: /^\s*(?:- )?(?:recovery_)?expression:\s*(.*)$/,
  xml: /<(?:recovery_)?expression>([^<]*)$/,
  json: /"(?:recovery_)?expression"\s*:\s*"((?:\\.|[^"\\])*)$/,
};
const MASTER = /(?:master_item:|<master_item>|"master_item"\s*:\s*\{)\s*$/;
const TYPE = /(?:^\s*type:\s*|<type>|"type"\s*:\s*")(\w+)/m;

export function templateValues(
  text: string,
  offset: number,
  language: string,
  explicit = false,
): TemplateValues | null {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const line = text.slice(lineStart, offset);
  const macro = /\{[#$][A-Z0-9_.]*$/.exec(line)?.[0];
  if (macro !== undefined) {
    // Без недописанного макроса документ разбирается (иначе `{` ломает YAML).
    const clean = text.slice(0, offset - macro.length) + text.slice(offset);
    const values = macro.startsWith('{$')
      ? userMacros(text)
      : macrosAt(clean, offset - macro.length);
    return { typed: macro, values: values.filter((v) => v.startsWith(macro)) };
  }
  const expr = EXPRESSION[language]?.exec(line)?.[1];
  if (expr !== undefined) {
    // Недописанная строка может ломать разбор – убираем начатое значение.
    const clean = text.slice(0, offset - expr.length) + text.slice(offset);
    const macros = [...macrosAt(clean, offset - expr.length), ...userMacros(text)];
    const data = { macros, keys: [], hosts: templateHosts(clean) };
    const found = suggest(expr, 'expression', data, explicit);
    return found ? { typed: found.typed, values: found.options } : null;
  }
  const match = FIELD[language]?.exec(line);
  if (!match) return null;
  const [, field, typed = ''] = match;
  if (field === 'units') return { typed, values: UNITS };
  const before = text.slice(0, lineStart + match.index);
  if (MASTER.test(before)) {
    const values = locateObjects(text)
      .filter((o) => o.kind === 'item' || o.kind === 'item-prototype')
      .map((o) => valueAtPath(o.value, 'key'))
      .filter((k): k is string => typeof k === 'string');
    return { typed, values };
  }
  // `type` ищется рядом с полем; без него считаем элемент агентским.
  const near = [...before.split('\n').slice(-9), ...text.slice(offset).split('\n').slice(1, 8)];
  const type = TYPE.exec(near.join('\n'))?.[1] ?? 'ZABBIX_PASSIVE';
  return { typed, values: ITEM_KEYS[type] ?? [] };
}

/** Экранирование вставки под формат файла. */
export function escapeValue(value: string, language: string): string {
  if (language === 'json') return JSON.stringify(value).slice(1, -1);
  if (language === 'xml') {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  return value;
}
