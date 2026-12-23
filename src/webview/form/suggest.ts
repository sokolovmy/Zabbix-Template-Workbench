/// <reference lib="dom" />
/** Выпадающий список автодополнения под строкой и многострочным полем. */
import type { Suggestion } from '../../core/complete/suggest';

type Field = HTMLInputElement | HTMLTextAreaElement;
const isField = (t: EventTarget | null): t is Field =>
  (t instanceof HTMLInputElement && t.type === 'text') || t instanceof HTMLTextAreaElement;

export const SUGGEST_DELAY_MS = 300;

export function initSuggest(
  root: HTMLElement,
  optionsFor: (input: Field, before: string) => Suggestion | null,
): () => void {
  const list = document.createElement('ul');
  list.className = 'zbx-suggest';
  list.hidden = true;
  document.body.append(list);
  let field: Field | null = null;
  let found: Suggestion | null = null;
  let active = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const close = (): void => {
    clearTimeout(timer);
    list.hidden = true;
  };
  const mark = (index: number): void => {
    list.children[active]?.classList.remove('active');
    active = (index + list.children.length) % list.children.length;
    list.children[active]?.classList.add('active');
    list.children[active]?.scrollIntoView?.({ block: 'nearest' });
  };
  const pick = (value: string): void => {
    close();
    if (!field || !found) return;
    const caret = field.selectionEnd ?? field.value.length;
    const head = field.value.slice(0, caret - found.typed.length) + value;
    field.value = head + field.value.slice(caret);
    field.setSelectionRange(head.length, head.length);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const show = (input: Field): void => {
    if (!input.isConnected || document.activeElement !== input) return;
    field = input;
    found = optionsFor(input, input.value.slice(0, input.selectionEnd ?? input.value.length));
    if (!found) return close();
    list.replaceChildren(
      ...found.options.map((value) => {
        const li = document.createElement('li');
        li.textContent = value;
        li.addEventListener('click', () => pick(value));
        return li;
      }),
    );
    list.hidden = false;
    const r = input.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 4;
    const up = below < 160 && r.top > below;
    list.style.left = `${r.left}px`;
    list.style.minWidth = `${Math.min(r.width, 320)}px`;
    list.style.top = up ? 'auto' : `${r.bottom}px`;
    list.style.bottom = up ? `${window.innerHeight - r.top}px` : 'auto';
    list.style.maxHeight = `${Math.min(240, up ? r.top - 4 : below)}px`;
    list.scrollTop = 0;
    active = 0;
    mark(0);
  };

  list.addEventListener('mousedown', (e) => e.preventDefault()); // фокус остаётся в поле
  root.addEventListener('input', (e) => {
    if (!isField(e.target) || !(e as InputEvent).inputType) return;
    const input = e.target;
    close();
    timer = setTimeout(() => show(input), SUGGEST_DELAY_MS);
  });
  root.addEventListener('focusout', close);
  window.addEventListener(
    'scroll',
    (e) => {
      if (e.target !== list) close();
    },
    true,
  );
  root.addEventListener('keydown', (e) => {
    if (!isField(e.target)) return;
    if (list.hidden) {
      // ↓ в строке открывает список сразу; сочетание клавиш – через команду VS Code
      if (e.key !== 'ArrowDown' || !(e.target instanceof HTMLInputElement)) return;
      e.preventDefault();
      show(e.target);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      mark(active + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pick(list.children[active]?.textContent ?? '');
    } else if (e.key === 'Escape') {
      close();
    }
  });
  return () => {
    if (isField(document.activeElement)) show(document.activeElement);
  };
}
