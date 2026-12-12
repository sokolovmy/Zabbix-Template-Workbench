/**
 * Константы PHP (`defines.inc.php`, `CXmlConstantName/Value` на коммите
 * `zabbix.lock`), используемые хуками V2. Числа – значения `*Value`,
 * строки – значения `*Name` (в файле шаблона стоят имена).
 */

// defines.inc.php: SYSMAP_ELEMENT_TYPE_*
export const SYSMAP_ELEMENT_TYPE = {
  HOST: 0,
  MAP: 1,
  TRIGGER: 2,
  HOST_GROUP: 3,
  IMAGE: 4,
} as const;

// defines.inc.php: GRAPH_YAXIS_TYPE_*
export const GRAPH_YAXIS_TYPE = {
  CALCULATED: 0,
  FIXED: 1,
  ITEM_VALUE: 2,
} as const;

// CXmlConstantName
export const XML_NAME = {
  ITEM: 'ITEM',
  SCRIPT: 'SCRIPT',
  WEBHOOK: 'WEBHOOK',
} as const;

// CXmlConstantValue (через defines.inc.php)
export const XML_VALUE = {
  /** MEDIA_TYPE_SCRIPT = MEDIA_TYPE_EXEC */
  MEDIA_TYPE_SCRIPT: 1,
  /** MEDIA_TYPE_WEBHOOK */
  MEDIA_TYPE_WEBHOOK: 4,
} as const;

// CXmlConstantName::DASHBOARD_WIDGET_FIELD_TYPE_* / CXmlConstantValue через ZBX_WIDGET_FIELD_TYPE_*
export const WIDGET_FIELD_TYPE_NAME = {
  INTEGER: 'INTEGER',
  STRING: 'STRING',
  GROUP: 'GROUP',
  HOST: 'HOST',
  ITEM: 'ITEM',
  ITEM_PROTOTYPE: 'ITEM_PROTOTYPE',
  GRAPH: 'GRAPH',
  GRAPH_PROTOTYPE: 'GRAPH_PROTOTYPE',
  MAP: 'MAP',
  SERVICE: 'SERVICE',
  SLA: 'SLA',
  USER: 'USER',
  ACTION: 'ACTION',
  MEDIA_TYPE: 'MEDIA_TYPE',
} as const;

export const WIDGET_FIELD_TYPE_VALUE = {
  INTEGER: 0,
  STRING: 1,
  GROUP: 2,
  HOST: 3,
  ITEM: 4,
  ITEM_PROTOTYPE: 5,
  GRAPH: 6,
  GRAPH_PROTOTYPE: 7,
  MAP: 8,
  SERVICE: 9,
  SLA: 10,
  USER: 11,
  ACTION: 12,
  MEDIA_TYPE: 13,
} as const;
