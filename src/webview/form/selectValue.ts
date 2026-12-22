/// <reference lib="dom" />
/** Значение из файла, которого нет в списке, добавляется вариантом, а не подменяется. */
export function setSelectOption(select: HTMLSelectElement, value: string): void {
  if (!Array.from(select.options).some((o) => o.value === value)) {
    if (value === '') {
      select.selectedIndex = 0;
      return;
    }
    select.add(new Option(value, value));
  }
  select.value = value;
}
