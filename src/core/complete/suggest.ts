/** Что подсказать перед курсором: LLD-макросы, формулы calculated, JavaScript. */
export interface CompletionData {
  macros: string[];
  keys: string[];
  /** Шаблоны файла и ключи их item – для выражений триггеров. */
  hosts?: Record<string, string[]>;
  triggers?: { name: string; expression: string; recovery_expression: string }[];
}
export interface Suggestion {
  /** Набранная часть, которую заменяет вариант. */
  typed: string;
  options: string[];
}

const FORMULA =
  'last avg min max sum count change nodata first percentile trendavg trendmax trendmin trendsum trendcount abs round length find bucket_percentile last_foreach avg_foreach sum_foreach max_foreach min_foreach count_foreach exists_foreach'.split(
    ' ',
  );
/** Логические операции выражений Zabbix. */
const LOGICAL = ['and', 'or', 'not'];
const JS =
  'value return function var JSON.parse( JSON.stringify( Zabbix.log( Zabbix.sleep( HttpRequest() request.get( request.post( request.addHeader( request.getStatus() parseInt( parseFloat( Math.round( isNaN( throw try catch forEach( indexOf( replace( split( match( length push( Object.keys( encodeURIComponent( btoa( hmac( sha256( md5('.split(
    ' ',
  );

export const lldMacros = (text: string): string[] => [
  ...new Set(text.match(/\{#[A-Z0-9_.]+\}/g) ?? []),
];

/** Пользовательские макросы, которые встречаются в файле (глобальные живут только на сервере). */
export const userMacros = (text: string): string[] => [
  ...new Set((text.match(/\{\$[A-Z0-9_.]+(?=[:}])/g) ?? []).map((m) => `${m}}`)),
];

export function suggest(
  before: string,
  language: string,
  data: CompletionData,
  /** Подсказки вызваны вручную (Ctrl+Space). */
  explicit = false,
): Suggestion | null {
  const found = (re: RegExp, options: string[]): Suggestion | null => {
    const typed = re.exec(before)?.[0];
    if (typed === undefined) return null;
    const match = options.filter((o) => o.startsWith(typed) && o !== typed);
    return match.length > 0 ? { typed, options: match } : null;
  };
  // После пробела операцию предлагаем только по Ctrl+Space: иначе Enter вставит её сам.
  if (explicit && (language === 'expression' || language === 'formula')) {
    if (/\b(and|or)\s+$/.test(before)) return { typed: '', options: ['not'] };
    if (/[)}\w]\s+$/.test(before)) return { typed: '', options: LOGICAL };
  }
  // Голая `{` в выражении – и макрос, и начало `{host:key}` синтаксиса до 5.4.
  const hostForms =
    language === 'expression' && before.endsWith('{') && data.macros.length > 0
      ? Object.keys(data.hosts ?? {}).map((n) => `{${n}:`)
      : [];
  const macro = found(/\{[#$]?[A-Z0-9_.]*$/, [...data.macros, ...hostForms]);
  if (macro) return macro;
  if (language === 'expression') {
    const hosts = data.hosts ?? {};
    const names = Object.keys(hosts);
    // 5.4+: func(/host/key); до 5.4: {host:key.func()}
    const key = /(?:\(\s*\/([^/(){}]+)\/|\{([^{}:$#]+):)([^,(){}]*)$/.exec(before);
    if (key) {
      const typed = key[3]!;
      const match = (hosts[key[1] ?? key[2]!] ?? []).filter(
        (k) => k.startsWith(typed) && k !== typed,
      );
      return match.length > 0 ? { typed, options: match } : null;
    }
    return (
      found(
        /(?<=\(\s*)\/[^/(),]*$/,
        names.map((n) => `/${n}/`),
      ) ??
      found(
        /(?<=\{)[^{}:$#]*$/,
        names.map((n) => `${n}:`),
      ) ??
      found(/\b[a-z_]+$/, [...FORMULA, ...LOGICAL])
    );
  }
  if (language === 'formula') {
    return (
      found(
        /\/\/[^,()]*$/,
        data.keys.map((k) => `//${k}`),
      ) ?? found(/\b[a-z_]+$/, [...FORMULA, ...LOGICAL])
    );
  }
  return language === 'javascript' ? found(/\b[A-Za-z_][\w.]+$/, JS) : null;
}
