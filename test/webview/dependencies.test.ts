import { describe, expect, it } from 'vitest';
import { triggerLayout } from '../../src/core/forms/trigger.layout';
import { renderFormHtml } from '../../src/webview/form/render';

describe('вкладка Dependencies', () => {
  it('список имён и выбор триггера для добавления', () => {
    const triggers = [
      { name: 'Ping lost', expression: 'a=0', recovery_expression: '' },
      { name: 'CPU high', expression: 'b>1', recovery_expression: '' },
    ];
    const html = renderFormHtml(
      { ...triggerLayout, completions: { macros: [], keys: [], triggers } },
      { dependencies: [{ name: 'Ping lost', expression: 'a=0' }] },
    );
    expect(html).toContain('title="a=0" value="Ping lost"');
    expect(html).toContain('<option value="1">CPU high</option>');
    expect(html).not.toContain('<option value="0">');
    expect(html).not.toContain('<th>Recovery expression</th>');
  });
});
