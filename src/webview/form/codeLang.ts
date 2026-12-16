/**
 * H2: язык вложенного кода поля формы – для монтажа CodeMirror (editors.ts).
 *
 * Те же поля, что подсвечивает H1 (`docs/contracts/highlight.ts`):
 * JavaScript – `params` при `type: SCRIPT`/`BROWSER` и `parameters` шагов
 * препроцессинга `type: JAVASCRIPT`; JSON – `posts` при `post_type: JSON`;
 * выражения – `expression`/`recovery_expression`; формулы – `params` при
 * `type: CALCULATED` и `query.filter.formula`. Чистая функция: только
 * данные раскладки и значения, без DOM и vscode API.
 */
import type { FormRow, FormValue } from '../../../docs/contracts/view';

export type CodeLanguage = 'javascript' | 'json' | 'expression' | 'formula';

/** Типы айтема с JavaScript-кодом в `params` (контракт H1). */
const SCRIPT_TYPES: ReadonlySet<string> = new Set(['SCRIPT', 'BROWSER']);

/** Значение поля `type`/`post_type` в значениях формы. */
const enumValue = (values: Record<string, FormValue>, path: string): string => {
  const v = values[path];
  return typeof v === 'string' ? v : '';
};

/**
 * Язык кода строки раскладки; null – поле не содержит вложенный код
 * (обычный textarea/text). Выбор синтаксиса выражений (новый/старый) –
 * отдельно, по версии файла (`usesLegacySyntax`).
 */
export function codeLanguageFor(
  row: FormRow,
  values: Record<string, FormValue>,
): CodeLanguage | null {
  switch (row.path) {
    case 'params': {
      const type = enumValue(values, 'type');
      if (SCRIPT_TYPES.has(type)) return 'javascript';
      if (type === 'CALCULATED') return 'formula';
      return null;
    }
    case 'expression':
    case 'recovery_expression':
      return 'expression';
    case 'query.filter.formula':
      return 'formula';
    case 'posts':
      return enumValue(values, 'post_type') === 'JSON' ? 'json' : null;
    default:
      break;
  }
  // Резерв по id строки: `path` у строк раскладки стабилен (F1), но id –
  // контракт раскладки; если путь изменится, язык не потеряется.
  switch (row.id) {
    case 'script':
    case 'browser_script':
      return 'javascript';
    case 'formula':
    case 'query_formula':
      return 'formula';
    default:
      return null;
  }
}

/**
 * Язык кода ячейки `parameters` шага препроцессинга: JavaScript только у
 * шагов `type: JAVASCRIPT` (контракт H1). Остальные типы шагов – обычный
 * текст (в Zabbix у каждого типа свои поля параметров; раскладка F1 – одна
 * колонка, см. `docs/handoff/D1c.md`).
 */
export function stepCodeLanguage(record: Record<string, FormValue>): CodeLanguage | null {
  return enumValue(record, 'type') === 'JAVASCRIPT' ? 'javascript' : null;
}

/**
 * Старый синтаксис выражений (≤5.2, `parseLegacyExpression`) – как выбор
 * парсера в H1: новый синтаксис с 5.4. Версия неизвестна (null) – новый
 * синтаксис (дефолт Zabbix 5.4+).
 */
export function usesLegacySyntax(version: string | null | undefined): boolean {
  if (version === null || version === undefined) return false;
  const [major = 0, minor = 0] = version.split('.').map(Number);
  return !(major > 5 || (major === 5 && minor >= 4));
}
