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

// defines.inc.php: ITEM_TYPE_* (V3: validateAuthType, validateMasterItem)
export const ITEM_TYPE = {
  /** ITEM_TYPE_SSH */
  SSH: 13,
  /** ITEM_TYPE_DEPENDENT */
  DEPENDENT: 18,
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

// CXmlConstantName::AUTH (V3: getAuthTypeExtendedRules); значения – CXmlConstantValue:
// PASSWORD/PUBLIC_KEY = ITEM_AUTHTYPE_*, NONE = IPMI_AUTHTYPE_NONE, BASIC..DIGEST = ZBX_HTTP_AUTH_*
export const AUTH_NAME = {
  NONE: 'NONE',
  PASSWORD: 'PASSWORD',
  PUBLIC_KEY: 'PUBLIC_KEY',
  BASIC: 'BASIC',
  NTLM: 'NTLM',
  KERBEROS: 'KERBEROS',
  DIGEST: 'DIGEST',
  SSH: 'SSH',
  AND_OR: 'AND_OR',
} as const;

export const AUTH_VALUE = {
  /** ITEM_AUTHTYPE_PASSWORD */
  PASSWORD: 0,
  /** ITEM_AUTHTYPE_PUBLICKEY */
  PUBLIC_KEY: 1,
  /** IPMI_AUTHTYPE_NONE (CXmlConstantValue::NONE) */
  NONE: 0,
  /** ZBX_HTTP_AUTH_BASIC */
  BASIC: 1,
  /** ZBX_HTTP_AUTH_NTLM */
  NTLM: 2,
  /** ZBX_HTTP_AUTH_KERBEROS */
  KERBEROS: 3,
  /** ZBX_HTTP_AUTH_DIGEST (только 5.2+) */
  DIGEST: 4,
} as const;

// CXmlConstantName::CHECK_NOT_SUPPORTED / ITEM_PREPROCESSING_ERROR_HANDLER (V3)
export const PREPROC_NAME = {
  CHECK_NOT_SUPPORTED: 'CHECK_NOT_SUPPORTED',
  ORIGINAL_ERROR: 'ORIGINAL_ERROR',
  DISCARD_VALUE: 'DISCARD_VALUE',
  CUSTOM_VALUE: 'CUSTOM_VALUE',
  CUSTOM_ERROR: 'CUSTOM_ERROR',
} as const;

// CXmlConstantValue через ZBX_PREPROC_* (V3: defaultPreprocErrHandler)
export const PREPROC_VALUE = {
  /** ZBX_PREPROC_VALIDATE_NOT_SUPPORTED */
  CHECK_NOT_SUPPORTED: 26,
  /** ZBX_PREPROC_FAIL_DEFAULT */
  ORIGINAL_ERROR: 0,
  /** ZBX_PREPROC_FAIL_DISCARD_VALUE */
  DISCARD_VALUE: 1,
  /** ZBX_PREPROC_FAIL_SET_VALUE */
  CUSTOM_VALUE: 2,
  /** ZBX_PREPROC_FAIL_SET_ERROR */
  CUSTOM_ERROR: 3,
} as const;

// C50ImportValidator::SCREEN_RESOURCE_TYPE_* и defines.inc.php TIME_TYPE_HOST (V3)
export const SCREEN_RESOURCE_TYPE = {
  GRAPH: 0,
  SIMPLE_GRAPH: 1,
  PLAIN_TEXT: 3,
  CLOCK: 7,
  LLD_SIMPLE_GRAPH: 19,
  LLD_GRAPH: 20,
} as const;

export const TIME_TYPE = {
  /** TIME_TYPE_HOST */
  HOST: 2,
} as const;
