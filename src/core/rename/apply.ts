/** Переименования, вызванные правкой формы, и план обновления ссылок. */
import type { EditOp, EditPath, EditReplacement } from '../../../docs/contracts/edit';
import type { RenameChange, RenamePlan } from '../../../docs/contracts/rename';
import { parseDocument } from '../document';
import { locateObjects, valueAtPath, type LocatedObject } from '../form/locate';
import { planReferenceUpdates } from '.';

const EMPTY_PLAN: RenamePlan = { updates: [], skipped: [] };

/** Имя шаблона-владельца для editPath объекта; null – шаблона-предка нет. */
function templateNameFor(editPath: EditPath, objects: LocatedObject[]): string | null {
  for (const o of objects) {
    if (o.kind !== 'template' || o.editPath.length >= editPath.length) continue;
    let isPrefix = true;
    for (let i = 0; i < o.editPath.length; i++) {
      if (o.editPath[i] !== editPath[i]) {
        isPrefix = false;
        break;
      }
    }
    if (!isPrefix) continue;
    const name = valueAtPath(o.value, 'template');
    return typeof name === 'string' ? name : '';
  }
  return null;
}

/**
 * ≥5.4: value maps – таблица в форме шаблона. Правка приходит списком целиком
 * или отдельной ячейкой `valuemaps.<i>.name`; строки сопоставляются по месту.
 */
function valueMapRenames(located: LocatedObject, ops: EditOp[]): RenameChange[] {
  if (located.kind !== 'template') return [];
  const host = valueAtPath(located.value, 'template');
  const before = valueAtPath(located.value, 'valuemaps');
  if (typeof host !== 'string' || !Array.isArray(before)) return [];
  const names = before.map((map) => valueAtPath(map, 'name'));
  const at = located.editPath.length;
  const changes: RenameChange[] = [];
  const add = (oldValue: unknown, newValue: unknown): void => {
    if (typeof oldValue !== 'string' || typeof newValue !== 'string') return;
    if (oldValue === '' || newValue === '' || oldValue === newValue) return;
    changes.push({ kind: 'valuemap_name', host, oldValue, newValue });
  };
  for (const op of ops) {
    if (op.kind !== 'set' || op.path[at] !== 'valuemaps') continue;
    const [index, field] = op.path.slice(at + 1);
    if (index === undefined && Array.isArray(op.value) && op.value.length === names.length) {
      const after = op.value.map((map) => valueAtPath(map, 'name'));
      names.forEach((name, i) => {
        // Переставленные строки – не переименование.
        if (!after.includes(name as string)) add(name, after[i]);
      });
    } else if (field === 'name') {
      add(names[Number(String(index).replace(/\D/g, ''))], op.value);
    }
  }
  return changes;
}

/**
 * Переименования из диффа формы (карточка F3): ключ айтема/прототипа/правила
 * LLD, техническое имя шаблона (`template`; `name` – видимое, ссылок не
 * меняет), имя триггера. Старое значение – из документа (текущий текст), как
 * в индексе ссылок; пути – только верхний уровень объекта.
 */
function renameChangesFor(
  located: LocatedObject,
  ops: EditOp[],
  objects: LocatedObject[],
): RenameChange[] {
  const changes: RenameChange[] = valueMapRenames(located, ops);
  for (const op of ops) {
    // `ops` несут полный путь документа: поле объекта – после `editPath`.
    if (op.kind !== 'set' || op.path.length !== located.editPath.length + 1) continue;
    const field = op.path[located.editPath.length];
    if (typeof field !== 'string') continue;
    const oldValue = valueAtPath(located.value, field);
    const newValue = op.value;
    if (typeof oldValue !== 'string' || typeof newValue !== 'string') continue;
    if (oldValue === '' || newValue === '' || oldValue === newValue) continue;
    switch (located.kind) {
      case 'item':
      case 'item-prototype':
      case 'lld':
      case 'discovery-prototype': {
        if (field !== 'key') break;
        const host = templateNameFor(located.editPath, objects);
        if (host !== null) changes.push({ kind: 'item_key', host, oldValue, newValue });
        break;
      }
      case 'template': {
        if (field === 'template') changes.push({ kind: 'template_name', oldValue, newValue });
        break;
      }
      case 'trigger':
      case 'trigger-prototype': {
        if (field === 'name' || field === 'description') {
          changes.push({ kind: 'trigger_name', oldValue, newValue });
        }
        break;
      }
      default:
        break;
    }
  }
  return changes;
}

/**
 * План обновления ссылок для «Применить»: индекс S2 по исходному тексту,
 * замены – в его координатах; занятые диапазоны правок полей – в `occupied`.
 */
export function planRenameUpdates(
  text: string,
  located: LocatedObject,
  ops: EditOp[],
  occupied: EditReplacement[],
): RenamePlan {
  const version = parseDocument(text).version;
  if (version === null) return EMPTY_PLAN;
  const changes = renameChangesFor(located, ops, locateObjects(text));
  if (changes.length === 0) return EMPTY_PLAN;
  return planReferenceUpdates(text, version, changes, {
    occupied: occupied.map((r) => r.range),
  });
}
