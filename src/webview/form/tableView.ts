/// <reference lib="dom" />
/**
 * Вид таблиц: сортировка по столбцам (только на экране, файл не меняется)
 * и ширина столбцов мышью. Выбор живёт, пока открыта форма.
 */
const SORTABLE = new Set(['macros', 'tags', 'valuemaps']);
const sorting = new Map<string, { column: number; dir: 1 | -1 }>();
const widths = new Map<string, number[]>();

const cellText = (row: Element, column: number): string => {
  const field = row.children[column]?.querySelector<HTMLInputElement | HTMLSelectElement>(
    'select, textarea, input:not([type="hidden"])',
  );
  if (field?.tagName === 'SELECT')
    return (field as HTMLSelectElement).selectedOptions[0]?.text ?? '';
  return field?.value ?? '';
};

function sortRows(table: HTMLTableElement, name: string, heads: HTMLElement[]): void {
  const { column, dir } = sorting.get(name) ?? { column: 1, dir: 1 };
  heads.forEach((th, i) => {
    if (i === column) th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
    else th.removeAttribute('aria-sort');
  });
  const body = table.tBodies[0]!;
  const rows = [...body.querySelectorAll<HTMLElement>(':scope > tr.form_row')];
  const addRow = [...body.children].find((tr) => !/form_row/.test(tr.className)) ?? null;
  rows.sort((a, b) => {
    const [x, y] = [cellText(a, column), cellText(b, column)];
    // Пустые (новые) строки – всегда в конце.
    if (x === '' || y === '') return Number(x === '') - Number(y === '');
    return dir * x.localeCompare(y, undefined, { numeric: true });
  });
  for (const row of rows) {
    const next = row.nextElementSibling;
    const details = next?.classList.contains('form_row-details') ? next : null;
    body.insertBefore(row, addRow);
    if (details) body.insertBefore(details, addRow);
  }
}

/** Таблица всегда во всю ширину: последний столбец с данными забирает остаток. */
function applyWidths(table: HTMLTableElement, sizes: number[], rest: number): void {
  const cols = table.querySelectorAll<HTMLElement>(':scope > colgroup > col');
  cols.forEach((col, i) => (col.style.width = i === rest ? '' : `${sizes[i] ?? 0}px`));
  table.style.tableLayout = 'fixed';
  table.classList.add('zbx-sized');
}

function resizer(
  table: HTMLTableElement,
  name: string,
  heads: HTMLElement[],
  column: number,
  rest: number,
): HTMLElement {
  const grip = document.createElement('span');
  grip.className = 'zbx-resize';
  grip.addEventListener('click', (e) => e.stopPropagation());
  grip.addEventListener('mousedown', (down) => {
    down.preventDefault();
    const sizes = heads.map((th) => th.getBoundingClientRect().width);
    const start = sizes[column]!;
    // Сколько можно забрать у крайнего столбца.
    const max = start + sizes[rest]! - 70;
    const move = (e: MouseEvent): void => {
      sizes[column] = Math.max(70, Math.min(max, start + e.clientX - down.clientX));
      widths.set(name, sizes);
      applyWidths(table, sizes, rest);
    };
    const up = (): void => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      // Отпускание мыши над заголовком даёт `click` – это не смена сортировки.
      table.dataset.resizing = '1';
      setTimeout(() => delete table.dataset.resizing);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
  return grip;
}

export function enhanceTables(root: ParentNode): void {
  root.querySelectorAll<HTMLTableElement>('table.table-forms:not(.zbx-deps)').forEach((table) => {
    const name = table.dataset.fieldName ?? '';
    const heads = [...table.querySelectorAll<HTMLElement>(':scope > thead th')];
    table.querySelectorAll<HTMLElement>(':scope > tbody > tr.form_row').forEach((row, i) => {
      row.dataset.row = String(i);
    });
    const sortable = SORTABLE.has(name);
    const rest = heads.reduce((last, th, i) => (th.textContent === '' ? last : i), -1);
    heads.forEach((th, i) => {
      // Крайние колонки – ручка перетаскивания и кнопки.
      if (th.textContent === '') return;
      if (i !== rest) th.append(resizer(table, name, heads, i, rest));
      if (!sortable) return;
      th.classList.add('zbx-sortable');
      th.addEventListener('click', () => {
        if (table.dataset.resizing) return;
        const now = sorting.get(name) ?? { column: 1, dir: 1 };
        sorting.set(name, { column: i, dir: now.column === i && now.dir === 1 ? -1 : 1 });
        sortRows(table, name, heads);
      });
    });
    if (sortable) {
      // Порядок задаёт сортировка – перетаскивать нечего.
      table.classList.add('zbx-sorted');
      sortRows(table, name, heads);
    }
    const sizes = widths.get(name);
    if (sizes) applyWidths(table, sizes, rest);
  });
}
