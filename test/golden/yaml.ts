/** Эталон в YAML получается из XML: отдельного файла не держим. */
import { parseDocument } from '../../src/core/document';
import { xmlItemName } from '../../src/core/form/locate';
import { valueFromAst } from '../../src/core/rules/ast';

function plain(node: any, key: string): unknown {
  if (node?.kind === 'map') {
    const tag = xmlItemName(key);
    const keys = node.keys as string[];
    // XML-список: `item`, `item1`, `item2`…
    // Список – только у ключа во множественном числе: `column: { column: … }` – не список.
    if (tag !== key && keys.length > 0 && keys.every((k) => k.replace(/\d+$/, '') === tag)) {
      return keys.map((k) => plain(node.entries.get(k), tag));
    }
    return Object.fromEntries(keys.map((k) => [k, plain(node.entries.get(k), k)]));
  }
  if (node?.items) return node.items.map((item: any) => plain(item, xmlItemName(key)));
  return String(node?.value ?? '');
}

/** Блочный YAML; строки – в двойных кавычках (это синтаксис JSON). */
function emit(value: unknown, pad: string): string {
  if (Array.isArray(value)) {
    return value
      .map((v) =>
        typeof v === 'string'
          ? `${pad}- ${JSON.stringify(v)}\n`
          : `${pad}- ${emit(v, `${pad}  `).slice(pad.length + 2)}`,
      )
      .join('');
  }
  return Object.entries(value as object)
    .map(([key, v]) => {
      if (typeof v === 'string') return `${pad}${key}: ${JSON.stringify(v)}\n`;
      return Object.keys(v as object).length === 0 ? '' : `${pad}${key}:\n${emit(v, `${pad}  `)}`;
    })
    .join('');
}

export const xmlToYaml = (xml: string): string => {
  const root = plain(valueFromAst(parseDocument(xml).document), '') as Record<string, any>;
  // Версия в YAML Zabbix – в одинарных кавычках.
  const version = root['zabbix_export'].version as string;
  return emit(root, '').replace(`  version: "${version}"`, `  version: '${version}'`);
};
