/// <reference lib="dom" />
/**
 * D1b: точка входа страницы предпросмотра формы Item (`item-preview.html`).
 * D1c: сценарий `?scenario=d1c` – мок с вложенными блоками (`item.mock-d1c.ts`):
 * multiselect'ы с поиском и шаги препроцессинга.
 * H2: сценарий `?scenario=code` – вычисляемый айтем (`item.mock-code.ts`):
 * редакторы кода (формула + шаг JAVASCRIPT) при строгом CSP страницы.
 *
 * Рендерит `itemLayout` с моками через `renderFormHtml` и включает кнопки тем,
 * переключение вкладок (как галерея D1a), поведение D1c: поиск в списках
 * multiselect и раскрытие строк таблиц по кнопке; H2: монтаж редакторов кода
 * (`editors.ts`, nonce из `<meta name="zbx-csp-nonce">`). Бандл собирается
 * `npm run preview:build` в `dist/form-preview.js` (file://).
 * Данные – только моки; значения из файла подставит webview (F2) через
 * сообщение `state` (контракт `view.ts`).
 */
import { itemLayout } from '../../core/forms/item.layout';
import { itemMock, itemMockOptions } from './item.mock';
import { itemMockD1c, itemMockD1cOptions } from './item.mock-d1c';
import { itemMockCode } from './item.mock-code';
import { renderFormHtml, scalarOf } from './render';
import { bindEnlargeButtons, mountCodeEditors } from './editors';

/**
 * D1c: multiselect с поиском – фильтр списка `.multiselect-available` по
 * тексту поля, выбор опции записывает значение в скрытый input (путь в схеме)
 * и подпись в видимое поле. Как в Zabbix: при фокусе список показывает все
 * опции (текст поля выделяется, ввод его заменяет), при потере фокуса без
 * выбора – восстанавливает подпись выбранного. В webview (F2) тот же контрол
 * сообщает изменение сообщением `edit` (контракт `view.ts`).
 */
function initPickers(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.multiselect-control').forEach((control) => {
    const box = control.querySelector<HTMLElement>('.multiselect');
    const search = control.querySelector<HTMLInputElement>('input[type="text"]');
    const hidden = control.querySelector<HTMLInputElement>('input[type="hidden"]');
    const list = control.querySelector<HTMLUListElement>('.multiselect-available');
    if (box === null || search === null || list === null) {
      return;
    }
    const options = Array.from(list.querySelectorAll<HTMLLIElement>('[role="option"]'));
    const labelOf = (value: string): string =>
      options.find((option) => (option.dataset.value ?? '') === value)?.textContent ?? '';
    const close = (): void => {
      list.hidden = true;
      box.classList.remove('active');
    };
    const filter = (query: string): void => {
      const needle = query.trim().toLowerCase();
      let shown = 0;
      options.forEach((option) => {
        const match = needle === '' || (option.textContent ?? '').toLowerCase().includes(needle);
        option.hidden = !match;
        if (match) {
          shown += 1;
        }
      });
      list.hidden = shown === 0;
    };
    search.addEventListener('focus', () => {
      box.classList.add('active');
      list.hidden = false;
      filter('');
      search.select();
    });
    search.addEventListener('input', () => {
      filter(search.value);
    });
    search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        close();
        search.value = labelOf(hidden?.value ?? '');
      }
    });
    search.addEventListener('blur', () => {
      window.setTimeout(() => {
        close();
        search.value = labelOf(hidden?.value ?? '');
      }, 150);
    });
    options.forEach((option) => {
      option.addEventListener('mousedown', (event) => {
        event.preventDefault();
        if (hidden !== null) {
          hidden.value = option.dataset.value ?? '';
        }
        search.value = option.textContent ?? '';
        options.forEach((other) => other.removeAttribute('aria-selected'));
        option.setAttribute('aria-selected', 'true');
        close();
      });
    });
  });
}

/** D1c: раскрытие строки таблицы (карточка override) по кнопке-значку. */
function initRowToggles(root: HTMLElement): void {
  root.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '[data-expand-target]',
    );
    if (!button) {
      return;
    }
    const details = root.querySelector<HTMLElement>(
      `#${CSS.escape(button.dataset.expandTarget ?? '')}`,
    );
    if (details === null) {
      return;
    }
    const open = details.hidden;
    details.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  });
}

function main(): void {
  const root = document.getElementById('form-root');
  if (!root) {
    return;
  }
  const scenario = new URLSearchParams(window.location.search).get('scenario');
  const mock = scenario === 'd1c' ? itemMockD1c : scenario === 'code' ? itemMockCode : itemMock;
  const options = scenario === 'd1c' ? itemMockD1cOptions : itemMockOptions;
  root.innerHTML = renderFormHtml(itemLayout, mock, { options, version: '8.2' });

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

  initPickers(root);
  initRowToggles(root);

  // H2: редакторы кода при строгом CSP страницы (nonce из meta). vscode API
  // нет – правки никуда не отправляются, документ меняется только локально.
  const nonce =
    document.querySelector<HTMLMetaElement>('meta[name="zbx-csp-nonce"]')?.content ?? '';
  mountCodeEditors(root, { nonce, version: '8.2', onEdit: () => {} });
  bindEnlargeButtons(root, () => ({
    nonce,
    version: '8.2',
    onEdit: () => {},
    getValue: (path) => scalarOf(mock[path]),
  }));
}

main();
