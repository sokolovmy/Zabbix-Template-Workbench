/// <reference lib="dom" />
/**
 * D1b: точка входа страницы предпросмотра формы Item (`item-preview.html`).
 *
 * Рендерит `itemLayout` с моками (`item.mock.ts`) через `renderFormHtml` и
 * включает кнопки тем и переключение вкладок (как галерея D1a). Бандл
 * собирается `npm run preview:build` в `dist/form-preview.js` (file://).
 * Данные – только моки; значения из файла подставит webview (F2) через
 * сообщение `state` (контракт `view.ts`).
 */
import { itemLayout } from '../../core/forms/item.layout';
import { itemMock, itemMockOptions } from './item.mock';
import { renderFormHtml } from './render';

function main(): void {
  const root = document.getElementById('form-root');
  if (!root) {
    return;
  }
  root.innerHTML = renderFormHtml(itemLayout, itemMock, {
    options: itemMockOptions,
    version: '8.2',
  });

  document.querySelectorAll<HTMLButtonElement>('[data-theme-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.documentElement.dataset.theme = btn.dataset.themeBtn ?? 'light';
      document.querySelectorAll('[data-theme-btn]').forEach((other) => {
        other.setAttribute('aria-pressed', String(other === btn));
      });
    });
  });

  document.addEventListener('click', (event) => {
    const anchor = (event.target as HTMLElement | null)?.closest('.ui-tabs-nav .ui-tabs-anchor');
    if (!anchor) {
      return;
    }
    event.preventDefault();
    const container = anchor.closest('.table-forms-container');
    if (!container) {
      return;
    }
    container.querySelectorAll('.ui-tabs-nav li').forEach((li) => {
      const active = li.contains(anchor);
      li.classList.toggle('ui-tabs-active', active);
      li.setAttribute('aria-expanded', String(active));
      li.querySelector('.ui-tabs-anchor')?.setAttribute('aria-selected', String(active));
    });
    const target = anchor.getAttribute('href')?.slice(1);
    container.querySelectorAll('.ui-tabs-panel').forEach((panel) => {
      panel.setAttribute('aria-hidden', String(panel.id !== target));
    });
  });
}

main();
