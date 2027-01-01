import { describe, expect, it } from 'vitest';
import { composeDelay, parseDelay } from '../../src/webview/form/intervals';

describe('delay: разбор и сборка', () => {
  it.each([
    '1m',
    '1m;50s/1-7,00:00-24:00;wd1-5h9',
    '0;h/2;m0-59/10',
    '{$D};{$F:"a;b/c"}/{$P};{$S}',
  ])('%s сохраняется без изменений', (delay) => {
    const { main, custom } = parseDelay(delay);
    expect(composeDelay(main, custom)).toBe(delay);
  });
  it('различает типы и пропускает незаполненные строки', () => {
    expect(parseDelay('1m;h/2').custom[0]?.scheduling).toBe(true);
    expect(composeDelay('1m', [{ scheduling: false, interval: '50s', period: '' }])).toBe('1m');
  });
});
