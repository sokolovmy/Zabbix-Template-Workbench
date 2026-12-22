/**
 * Update interval + Custom intervals. В файле это одна строка `delay`:
 * `1m;50s/1-7,00:00-24:00;wd1-5h9` (основной; гибкий interval/period; расписание).
 */
export interface CustomInterval {
  scheduling: boolean;
  interval: string;
  period: string;
}

/** Делит по разделителю, не заглядывая внутрь макросов `{...}`. */
const split = (value: string, sep: ';' | '/'): string[] =>
  value.match(new RegExp(`(?:\\{[^}]*\\}|[^${sep}{]|\\{)+`, 'g')) ?? [];

export function parseDelay(delay: string): { main: string; custom: CustomInterval[] } {
  const [main = '', ...rest] = split(delay, ';');
  const custom = rest.map((part) => {
    const [interval = '', ...period] = split(part, '/');
    // Расписание (`h/2`, `m0-59/10`) тоже содержит `/`, поэтому смотрим на начало.
    return period.length === 0 || /^(md|wd|h|m|s)/.test(part)
      ? { scheduling: true, interval: part, period: '' }
      : { scheduling: false, interval, period: period.join('/') };
  });
  return { main, custom };
}

/** Незаполненные строки в значение не попадают. */
export function composeDelay(main: string, custom: CustomInterval[]): string {
  const parts = custom.flatMap((c) => {
    if (c.scheduling) return c.interval === '' ? [] : [c.interval];
    return c.interval === '' || c.period === '' ? [] : [`${c.interval}/${c.period}`];
  });
  return parts.length === 0 ? main : [main || '1m', ...parts].join(';');
}
