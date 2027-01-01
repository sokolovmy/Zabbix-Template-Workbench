/**
 * Динамические опции форм: разрешение `optionSource` (см.
 * `contracts/view.ts`) по данным документа. Чистая функция: текст → опции.
 *
 * Источники, которые берутся из файла: items, valuemaps, templates,
 * host-groups, triggers. Перечисления (inventory-fields, telemetry-columns) –
 * статические списки Zabbix.
 */
import type { FormOption, OptionSource } from '../../contracts/view';
import { parseDocument } from '../document';
import { locateObjects } from './locate';

/** Поля inventory Zabbix (статический список, как в форме). */
/** Значения `inventory_link` из схемы; подпись строится из имени. */
const INVENTORY_FIELDS: FormOption[] =
  'NONE TYPE TYPE_FULL NAME ALIAS OS OS_FULL OS_SHORT SERIALNO_A SERIALNO_B TAG ASSET_TAG MACADDRESS_A MACADDRESS_B HARDWARE HARDWARE_FULL SOFTWARE SOFTWARE_FULL SOFTWARE_APP_A SOFTWARE_APP_B SOFTWARE_APP_C SOFTWARE_APP_D SOFTWARE_APP_E CONTACT LOCATION LOCATION_LAT LOCATION_LON NOTES CHASSIS MODEL HW_ARCH VENDOR CONTRACT_NUMBER INSTALLER_NAME DEPLOYMENT_STATUS URL_A URL_B URL_C HOST_NETWORKS HOST_NETMASK HOST_ROUTER OOB_IP OOB_NETMASK OOB_ROUTER DATE_HW_PURCHASE DATE_HW_INSTALL DATE_HW_EXPIRY DATE_HW_DECOMM SITE_ADDRESS_A SITE_ADDRESS_B SITE_ADDRESS_C SITE_CITY SITE_STATE SITE_COUNTRY SITE_ZIP SITE_RACK SITE_NOTES POC_1_NAME POC_1_EMAIL POC_1_PHONE_A POC_1_PHONE_B POC_1_CELL POC_1_SCREEN POC_1_NOTES POC_2_NAME POC_2_EMAIL POC_2_PHONE_A POC_2_PHONE_B POC_2_CELL POC_2_SCREEN POC_2_NOTES'
    .split(' ')
    .map((value) => ({
      value,
      label:
        value === 'NONE' ? '-None-' : value[0] + value.slice(1).toLowerCase().replace(/_/g, ' '),
    }));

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
