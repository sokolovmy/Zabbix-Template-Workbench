/**
 * Контракт F3: обновление ссылок при переименовании объектов.
 *
 * При «Применить» с изменённым ключом, именем объекта или шаблона все ссылки
 * из индекса (контракт S2 `refs.ts`) обновляются тем же `WorkspaceEdit`, что
 * и правки полей: текст – единственная модель данных, один Ctrl+Z откатывает
 * всё. Планировщик работает по исходному тексту (до правок полей) и возвращает
 * UTF-16-диапазоны замен относительно него.
 *
 * В выражениях/формулах (ссылки с `parts`) меняется только нужная часть по
 * позициям парсера (`core/lang`, S1): `parts.itemRange` – ключ,
 * `parts.hostRange` – хост. Null `hostRange` – пустой хост (`//key`): это
 * текущий шаблон, его переименование текст выражения не меняет.
 */
import type { ReferenceKind, RefRange } from './refs';

/**
 * Переименование значения объекта в файле (из диффа формы: старое значение
 * поля `key`/`name`/`template` → новое). `host` – имя владельца (шаблон/хост)
 * для айтема, valuemap и графа. Триггеры сопоставляются только по имени:
 * зависимости не хранят хост (имя уникально в пределах хоста).
 */
export type RenameChange =
  | { kind: 'item_key'; host: string; oldValue: string; newValue: string }
  | { kind: 'valuemap_name'; host: string; oldValue: string; newValue: string }
  | { kind: 'trigger_name'; oldValue: string; newValue: string }
  | { kind: 'graph_name'; host: string; oldValue: string; newValue: string }
  | {
      kind: 'group_name';
      group: 'template_group' | 'host_group';
      oldValue: string;
      newValue: string;
    }
  /** Имя шаблона или хоста (общее пространство имён Zabbix). */
  | { kind: 'template_name'; oldValue: string; newValue: string }
  | { kind: 'host_name'; oldValue: string; newValue: string };

/** Замена ссылки в исходном тексте (диапазон UTF-16, `end` исключительный). */
export interface RenameUpdate {
  range: RefRange;
  newText: string;
  /** Вид обновлённой ссылки (для подсчёта в уведомлении). */
  refKind: ReferenceKind;
}

/** Причина, по которой ссылка не обновлена. */
export type RenameSkipReason =
  /** Диапазон пересекается с занятой заменой (правка поля или другая замена). */
  | 'conflict'
  /** Ссылка совпала с переименованием, но позиции меняемой части нет. */
  | 'no-position';

export interface RenameSkipped {
  range: RefRange;
  refKind: ReferenceKind;
  reason: RenameSkipReason;
}

export interface RenamePlan {
  /** Отсортированы по `start` – в тот же `WorkspaceEdit`, что и правки полей. */
  updates: RenameUpdate[];
  skipped: RenameSkipped[];
}

export interface RenamePlanOptions {
  /** Диапазоны, уже занятые заменами (например, `EditResult.replacements`). */
  occupied?: RefRange[];
}

/**
 * Реализация контракта: `src/core/rename/index.ts`.
 *
 * `planReferenceUpdates(text, version, changes, opts?)` – строит индекс (S2)
 * по `text` и подбирает замены для всех ссылок, совпавших с переименованиями.
 * Вход не мутируется; замены не пересекаются между собой и с `opts.occupied`.
 */
export type PlanReferenceUpdates = (
  text: string,
  version: string,
  changes: RenameChange[],
  opts?: RenamePlanOptions,
) => RenamePlan;
