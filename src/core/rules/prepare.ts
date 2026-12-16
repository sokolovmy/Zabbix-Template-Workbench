/**
 * Порт `CImportValidator::validate()` (карточка V3): для версий 1.0–5.2
 * верхнеуровневый тег `screens` удаляется из данных до валидации версионным
 * валидатором (поддерживаемый диапазон – 5.0 и 5.2). Движок правил
 * (CImportValidatorGeneral) про screens ничего не знает – удаление делает
 * оркестратор (`validateDocumentCore`). Вход не мутируется: создаётся копия
 * пути `zabbix_export`.
 */
import type { ValueNode } from '../../../docs/contracts/diagnostics';

/** Версии, для которых `zabbix_export/screens` удаляется (часть списка CImportValidator). */
export const SCREENS_UNSET_VERSIONS: readonly string[] = ['5.0', '5.2'];

/** `unset($data['zabbix_export']['screens'])` для 5.0/5.2; иначе узел без изменений. */
export function unsetLegacyScreens(version: string, value: ValueNode): ValueNode {
  if (!SCREENS_UNSET_VERSIONS.includes(version) || value.kind !== 'map') return value;
  const exportNode = value.entries.get('zabbix_export');
  if (!exportNode || exportNode.kind !== 'map' || !exportNode.entries.has('screens')) {
    return value;
  }
  const entries = new Map(exportNode.entries);
  entries.delete('screens');
  const rootEntries = new Map(value.entries);
  rootEntries.set('zabbix_export', {
    kind: 'map',
    range: exportNode.range,
    entries,
    keys: exportNode.keys.filter((key) => key !== 'screens'),
  });
  return { kind: 'map', range: value.range, entries: rootEntries, keys: value.keys };
}
