/**
 * F3: обновление ссылок при переименовании (контракт `docs/contracts/rename.ts`).
 *
 * Индекс (S2) строится по исходному тексту – до правок полей; замены
 * возвращаются в его координатах UTF-16, поэтому extension layer добавляет их
 * в тот же `WorkspaceEdit`, что и `EditResult.replacements` (один Ctrl+Z).
 * В выражениях/формулах меняется только нужная часть по позициям парсера
 * (`parts.itemRange`/`parts.hostRange`); пустой хост (`//key`) – текущий
 * шаблон, его переименование текст выражения не меняет. Модуль не зависит от
 * vscode API и не мутирует вход.
 */
import type { Reference, RefRange } from '../../../docs/contracts/refs';
import type {
  RenameChange,
  RenamePlan,
  RenamePlanOptions,
  RenameSkipped,
  RenameUpdate,
} from '../../../docs/contracts/rename';
import { buildReferenceIndex } from '../semantic';

function intersects(a: RefRange, b: RefRange): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Замена ссылки под переименование; null – ссылка не совпала. */
function updateFor(ref: Reference, change: RenameChange): RenameUpdate | 'no-position' | null {
  const t = ref.target;
  switch (change.kind) {
    case 'item_key': {
      // `item` покрывает айтемы, прототипы и правила LLD (общая таблица
      // `items`); `discovery_rule` – ссылки parent_discovery_rule.
      if (
        (t.kind === 'item' || t.kind === 'discovery_rule') &&
        t.host === change.host &&
        t.key === change.oldValue
      ) {
        return {
          range: ref.parts !== undefined ? ref.parts.itemRange : ref.range,
          newText: change.newValue,
          refKind: ref.kind,
        };
      }
      return null;
    }
    case 'valuemap_name': {
      if (t.kind === 'valuemap' && t.host === change.host && t.name === change.oldValue) {
        return { range: ref.range, newText: change.newValue, refKind: ref.kind };
      }
      return null;
    }
    case 'trigger_name': {
      // зависимости не хранят хост – сопоставление по имени (уникально
      // в пределах хоста)
      if (t.kind === 'trigger' && t.name === change.oldValue) {
        return { range: ref.range, newText: change.newValue, refKind: ref.kind };
      }
      return null;
    }
    case 'graph_name': {
      if (t.kind === 'graph' && t.host === change.host && t.name === change.oldValue) {
        return { range: ref.range, newText: change.newValue, refKind: ref.kind };
      }
      return null;
    }
    case 'group_name': {
      if (t.kind === change.group && t.name === change.oldValue) {
        return { range: ref.range, newText: change.newValue, refKind: ref.kind };
      }
      return null;
    }
    case 'template_name':
    case 'host_name': {
      // общее пространство имён шаблонов и хостов: обновляются явные поля
      // `host` и хостовая часть выражений/формул
      switch (t.kind) {
        case 'item': {
          if (t.host !== change.oldValue) {
            return null;
          }
          if (ref.parts !== undefined) {
            // пустой хост (`//key`) – текущий шаблон: текст не меняется
            return ref.parts.hostRange === null
              ? null
              : { range: ref.parts.hostRange, newText: change.newValue, refKind: ref.kind };
          }
          // master_item: хост неявен (тот же шаблон), поля в файле нет
          if (ref.kind === 'master_item') {
            return null;
          }
          return ref.hostRange === undefined
            ? 'no-position'
            : { range: ref.hostRange, newText: change.newValue, refKind: ref.kind };
        }
        case 'discovery_rule':
        case 'valuemap':
          // хост неявен – поля в файле нет
          return null;
        case 'graph': {
          if (t.host !== change.oldValue) {
            return null;
          }
          return ref.hostRange === undefined
            ? 'no-position'
            : { range: ref.hostRange, newText: change.newValue, refKind: ref.kind };
        }
        case 'host': {
          // dashboard_host: range – и есть поле `host`
          if (t.name !== change.oldValue) {
            return null;
          }
          return { range: ref.range, newText: change.newValue, refKind: ref.kind };
        }
        default:
          return null;
      }
    }
  }
}

/**
 * Подобрать замены ссылок под переименования: индекс S2 по `text`, для каждой
 * совпавшей ссылки – диапазон и новый текст. Пересекающиеся с `opts.occupied`
 * и уже подобранными замены – в `skipped: conflict`; совпавшие ссылки без
 * позиции меняемой части – `skipped: no-position`.
 */
export function planReferenceUpdates(
  text: string,
  version: string,
  changes: RenameChange[],
  opts: RenamePlanOptions = {},
): RenamePlan {
  const { references } = buildReferenceIndex(text, version);
  const occupied = opts.occupied ?? [];
  const updates: RenameUpdate[] = [];
  const skipped: RenameSkipped[] = [];

  for (const ref of references) {
    for (const change of changes) {
      if (change.oldValue === change.newValue) {
        continue;
      }
      const u = updateFor(ref, change);
      if (u === null) {
        continue;
      }
      if (u === 'no-position') {
        skipped.push({ range: ref.range, refKind: ref.kind, reason: 'no-position' });
        continue;
      }
      const clash =
        occupied.some((r) => intersects(r, u.range)) ||
        updates.some((x) => intersects(x.range, u.range));
      if (clash) {
        skipped.push({ range: u.range, refKind: u.refKind, reason: 'conflict' });
        continue;
      }
      updates.push(u);
    }
  }

  updates.sort((a, b) => a.range.start - b.range.start || a.range.end - b.range.end);
  return { updates, skipped };
}
