/**
 * Ядро правок (контракт W1; XML/JSON – W2): минимальные текстовые правки
 * документа шаблона. Формат определяется текстом: `<` – XML, `{`/`[` – JSON,
 * иначе YAML. Типы операций и результата – в `docs/contracts/edit.ts`.
 */
import type { EditOp, EditOptions, EditResult } from '../../../docs/contracts/edit';
import { applyEdits as applyYamlEdits } from './yaml';
import { applyEditsXml } from './xml';
import { applyEditsJson } from './json';

/**
 * `applyEdits`: единственный вход ядра правок (контракт W1). Формат – по
 * первому значимому символу текста; операции применяются в порядке следования,
 * диапазоны каждой – относительно исходного текста; входы не мутируются.
 */
export function applyEdits(text: string, ops: EditOp[], opts: EditOptions = {}): EditResult {
  const head = text
    .replace(/^\uFEFF/, '')
    .replace(/^\s+/, '')
    .charAt(0);
  if (head === '<') return applyEditsXml(text, ops, opts);
  if (head === '{' || head === '[') return applyEditsJson(text, ops, opts);
  return applyYamlEdits(text, ops, opts);
}
