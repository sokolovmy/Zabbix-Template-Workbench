/**
 * Динамические опции форм (карточка F2): разрешение `optionSource` (контракт
 * F1) по данным документа. Чистая функция: текст → опции.
 *
 * Источники, которые берутся из файла: items, valuemaps, templates,
 * host-groups, triggers. Перечисления (inventory-fields, telemetry-columns) –
 * статические списки Zabbix.
 */
import type { FormOption, OptionSource } from '../../../docs/contracts/view';
import { parseDocument } from '../document';
import { locateObjects } from './locate';

/** Поля inventory Zabbix (статический список, как в форме). */
const INVENTORY_FIELDS: FormOption[] = [
  { value: '0', label: '-None-' },
  { value: '1', label: 'Type' },
  { value: '2', label: 'Type (Full details)' },
  { value: '3', label: 'Name' },
  { value: '4', label: 'Alias' },
  { value: '5', label: 'OS' },
  { value: '6', label: 'OS (Full details)' },
  { value: '7', label: 'OS (Short)' },
  { value: '8', label: 'Serial number A' },
  { value: '9', label: 'Serial number B' },
  { value: '10', label: 'Tag' },
  { value: '11', label: 'Asset tag' },
  { value: '12', label: 'MAC address A' },
  { value: '13', label: 'MAC address B' },
  { value: '14', label: 'Hardware' },
  { value: '15', label: 'Hardware (Full details)' },
  { value: '16', label: 'Software' },
  { value: '17', label: 'Software (Full details)' },
  { value: '18', label: 'Software application A' },
  { value: '19', label: 'Software application B' },
  { value: '20', label: 'Software application C' },
  { value: '21', label: 'Software application D' },
  { value: '22', label: 'Software application E' },
  { value: '23', label: 'Contact' },
  { value: '24', label: 'Location' },
  { value: '25', label: 'Location latitude' },
  { value: '26', label: 'Location longitude' },
  { value: '27', label: 'Notes' },
  { value: '28', label: 'Chassis' },
  { value: '29', label: 'Model' },
  { value: '30', label: 'HW architecture' },
  { value: '31', label: 'Vendor' },
];

/** Колонки телеметрии (статический список, как в форме). */
const TELEMETRY_COLUMNS: FormOption[] = [
  { value: 'timestamp', label: 'Timestamp' },
  { value: 'name', label: 'Name' },
  { value: 'value', label: 'Value' },
];

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** Опции `optionSource` по тексту документа. */
export function resolveOptions(text: string, source: OptionSource, query?: string): FormOption[] {
  let options: FormOption[] = [];
  switch (source.kind) {
    case 'items': {
      for (const o of locateObjects(text)) {
        if (o.kind !== 'item') continue;
        const rec = asRecord(o.value);
        if (!rec) continue;
        const key = typeof rec.key === 'string' ? rec.key : '';
        const name = typeof rec.name === 'string' ? rec.name : key;
        if (key) options.push({ value: key, label: name ? `${name} (${key})` : key });
      }
      break;
    }
    case 'valuemaps': {
      for (const o of locateObjects(text)) {
        if (o.kind !== 'valuemap') continue;
        const rec = asRecord(o.value);
        const name = rec && typeof rec.name === 'string' ? rec.name : o.nodeId;
        options.push({ value: name, label: name });
      }
      break;
    }
    case 'templates': {
      for (const o of locateObjects(text)) {
        if (o.kind !== 'template') continue;
        const rec = asRecord(o.value);
        const name =
          rec && typeof rec.template === 'string'
            ? rec.template
            : rec && typeof rec.name === 'string'
              ? rec.name
              : o.nodeId;
        options.push({ value: name, label: name });
      }
      break;
    }
    case 'host-groups': {
      // template_groups в корне документа.
      const { document } = parseDocument(text);
      const root = document.root;
      const groups: unknown[] = [];
      if (root.kind === 'mapping') {
        for (const e of root.entries) {
          if (String(e.key.value) === 'zabbix_export' && e.value.kind === 'mapping') {
            for (const ze of e.value.entries) {
              if (String(ze.key.value) === 'template_groups' && ze.value.kind === 'sequence') {
                for (const g of ze.value.items) groups.push(g);
              }
            }
          }
        }
      }
      for (const g of groups) {
        const rec = asRecord(g);
        const name = rec && typeof rec.name === 'string' ? rec.name : '';
        if (name) options.push({ value: name, label: name });
      }
      break;
    }
    case 'triggers': {
      for (const o of locateObjects(text)) {
        if (o.kind !== 'trigger') continue;
        const rec = asRecord(o.value);
        const name = rec && typeof rec.name === 'string' ? rec.name : o.nodeId;
        options.push({ value: name, label: name });
      }
      break;
    }
    case 'inventory-fields':
      options = INVENTORY_FIELDS;
      break;
    case 'telemetry-columns':
      options = TELEMETRY_COLUMNS;
      break;
    default:
      options = [];
  }

  if (query && query.trim() !== '') {
    const q = query.trim().toLowerCase();
    options = options.filter(
      (o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q),
    );
  }
  return options;
}
