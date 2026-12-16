/**
 * Реестр хуков схем (контракт `HookRegistry`) для версий 5.0–8.2 (карточки V2, V3).
 * Идентификаторы – `{"$fn": id}` из `schemas/*.json`
 * (см. `schemas/functions.json`); одинаковый PHP-код регистрируется под
 * несколькими id одним портом (hash reuse, правило карточки).
 */
import type {
  HookApi,
  HookRegistry,
  Rule,
  ValueMapNode,
  ValueScalar,
  ValueNode,
} from '../../../../docs/contracts/diagnostics';
import { getMapElementsExtendedRules, requiredMapElement, validateMapElements } from './maps';
import {
  validateGraphItems,
  validateYMaxItem,
  validateYMinItem,
  getYMaxItemExtendedRules,
  getYMinItemExtendedRules,
} from './graphs';
import { transformZero2Array, validateHttpPosts } from './http';
import {
  getMediaTypeParametersExtendedRules,
  getMediaTypeParametersExtendedRules50,
  validateMediaTypeParameters,
  type MediaTypeParametersRules,
} from './media';
import {
  getWidgetFieldValueExtendedRules52,
  getWidgetFieldValueExtendedRules70,
  getWidgetFieldValueExtendedRules80,
  validateWidgetFieldValue,
  type WidgetFieldRules,
} from './dashboards';
import {
  hasParentDiscoveryRule,
  notMqttGetKey,
  getAuthTypeExtendedRules50,
  getAuthTypeExtendedRules52,
  validateAuthType,
  validateMasterItem,
  itemFilterImport,
  type AuthTypeRules,
} from './items';
import { validateDateTime } from './datetime';
import { defaultPreprocErrHandler, validatePreprocErrHandler } from './preprocessing';
import { validateScreenItemResource } from './screens';

type NodeHook = (
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
) => ValueNode;
type PredicateHook = (data: ValueMapNode, path: string) => boolean;
type RulesHook = (data: ValueMapNode) => Rule;
/** Хук конвертера (`ex_default`): движок его не зовёт – регистрация для гейта и стадии R. */
type ConverterHook = (data: ValueMapNode) => ValueScalar;

/** node-хуки (`preprocessor`, `ex_validate`), общие для всех версий (5.0-код). */
const nodeHooks: Record<string, NodeHook> = {
  'transformZero2Array@1628f4d1': transformZero2Array,
  'validateGraphItems@ab117a21': validateGraphItems,
  'validateHttpPosts@a3d1deb6': validateHttpPosts,
  'validateMapElements@61e34327': validateMapElements,
  'validateYMaxItem@3c417e28': validateYMaxItem,
  'validateYMinItem@a79c83f9': validateYMinItem,
};

/** предикаты (`ex_required`, `if`). */
const predicateHooks: Record<string, PredicateHook> = {
  'requiredMapElement@63718f63': requiredMapElement,
  'closure@4a826d1b': notMqttGetKey,
  // Одна PHP-строка кода в двух inline-замыканиях C74 – один порт на два id.
  'closure@46751fb4': hasParentDiscoveryRule,
  'closure@828256eb': hasParentDiscoveryRule,
};

/** `get*ExtendedRules` – ex_rules; валидатор их не зовёт, их берёт конвертер (R). */
const sharedRulesHooks: Record<string, RulesHook> = {
  'getMapElementsExtendedRules@0d220f88': getMapElementsExtendedRules,
  'getMediaTypeParametersExtendedRules@94741f66': getMediaTypeParametersExtendedRules,
  'getYMaxItemExtendedRules@3a531454': getYMaxItemExtendedRules,
  'getYMinItemExtendedRules@0573ecdc': getYMinItemExtendedRules,
};

/** Версионные диапазоны партии V3 (в схемах 5.0–6.4 – 27 уникальных id). */
const V3_50 = ['5.0'];
const V3_50_60 = ['5.0', '5.2', '5.4', '6.0'];
const V3_50_62 = ['5.0', '5.2', '5.4', '6.0', '6.2'];
const V3_50_64 = ['5.0', '5.2', '5.4', '6.0', '6.2', '6.4'];
const V3_52_64 = ['5.2', '5.4', '6.0', '6.2', '6.4'];

interface VersionedEntry<T> {
  versions: readonly string[];
  hook: T;
}

/**
 * V3: node-хуки партии 5.0–6.4. `validateYMaxItem@c2a0013f`/`validateYMinItem@b28cfd46`
 * (инлайн-код 5.0) семантически идентичны делегированию 6.2 через
 * `get*ExtendedRules` – один порт на два хеша (правило карточки).
 */
const v3Calls: Record<string, VersionedEntry<NodeHook>> = {
  'validateDateTime@30cd2fc6': { versions: V3_50_62, hook: validateDateTime },
  'validateMasterItem@f48ae765': { versions: V3_50_64, hook: validateMasterItem },
  'itemFilterImport@7faef8bc': { versions: V3_50_64, hook: itemFilterImport },
  'validatePreprocErrHandler@02499152': {
    versions: V3_52_64,
    hook: validatePreprocErrHandler,
  },
  'validateScreenItemResource@ad714ed7': {
    versions: V3_50,
    hook: validateScreenItemResource,
  },
  'validateYMaxItem@c2a0013f': { versions: V3_50_60, hook: validateYMaxItem },
  'validateYMinItem@b28cfd46': { versions: V3_50_60, hook: validateYMinItem },
};

/** V3: ex_rules-строители партии 5.0–6.4 (берёт конвертер, не валидатор). */
const v3Rules: Record<string, VersionedEntry<RulesHook>> = {
  'getAuthTypeExtendedRules@49430f01': { versions: V3_50, hook: getAuthTypeExtendedRules50 },
  'getAuthTypeExtendedRules@93271566': { versions: V3_52_64, hook: getAuthTypeExtendedRules52 },
  'getMediaTypeParametersExtendedRules@28092d72': {
    versions: V3_50_62,
    hook: getMediaTypeParametersExtendedRules50,
  },
};

/** V3: хуки конвертера (`ex_default`); движок их не зовёт. */
const v3Converter: Record<string, VersionedEntry<ConverterHook>> = {
  'defaultPreprocErrHandler@d04df5ec': { versions: V3_52_64, hook: defaultPreprocErrHandler },
};

/** ex_rules-id widget-строителей по версиям. */
const widgetRulesHookByVersion: Record<string, [string, WidgetFieldRules]> = {
  '5.2': ['getWidgetFieldValueExtendedRules@fd74ab68', getWidgetFieldValueExtendedRules52],
  '5.4': ['getWidgetFieldValueExtendedRules@fd74ab68', getWidgetFieldValueExtendedRules52],
  '6.0': ['getWidgetFieldValueExtendedRules@fd74ab68', getWidgetFieldValueExtendedRules52],
  '6.2': ['getWidgetFieldValueExtendedRules@fd74ab68', getWidgetFieldValueExtendedRules52],
  '6.4': ['getWidgetFieldValueExtendedRules@fd74ab68', getWidgetFieldValueExtendedRules52],
  '7.0': ['getWidgetFieldValueExtendedRules@bec0c34e', getWidgetFieldValueExtendedRules70],
  '7.2': ['getWidgetFieldValueExtendedRules@bec0c34e', getWidgetFieldValueExtendedRules70],
  '7.4': ['getWidgetFieldValueExtendedRules@bec0c34e', getWidgetFieldValueExtendedRules70],
  '8.0': ['getWidgetFieldValueExtendedRules@242d0223', getWidgetFieldValueExtendedRules80],
  '8.2': ['getWidgetFieldValueExtendedRules@242d0223', getWidgetFieldValueExtendedRules80],
};

/**
 * Строитель `validateMediaTypeParameters@6a900ba3` по версиям: id один на все
 * схемы, но метод вызывает переопределяемый `getMediaTypeParametersExtendedRules`
 * (5.0–6.2 – строка-параметр script, 6.4+ – карта sortorder/value).
 */
const mediaRulesHookByVersion: Record<string, MediaTypeParametersRules> = {
  '5.0': getMediaTypeParametersExtendedRules50,
  '5.2': getMediaTypeParametersExtendedRules50,
  '5.4': getMediaTypeParametersExtendedRules50,
  '6.0': getMediaTypeParametersExtendedRules50,
  '6.2': getMediaTypeParametersExtendedRules50,
  '6.4': getMediaTypeParametersExtendedRules,
  '7.0': getMediaTypeParametersExtendedRules,
  '7.2': getMediaTypeParametersExtendedRules,
  '7.4': getMediaTypeParametersExtendedRules,
  '8.0': getMediaTypeParametersExtendedRules,
  '8.2': getMediaTypeParametersExtendedRules,
};

/** Строитель `validateAuthType@3feefadf` по версиям (5.0 – без DIGEST). */
const authRulesHookByVersion: Record<string, AuthTypeRules> = {
  '5.0': getAuthTypeExtendedRules50,
  '5.2': getAuthTypeExtendedRules52,
  '5.4': getAuthTypeExtendedRules52,
  '6.0': getAuthTypeExtendedRules52,
  '6.2': getAuthTypeExtendedRules52,
  '6.4': getAuthTypeExtendedRules52,
};

export const V2_VERSIONS = ['7.0', '7.2', '7.4', '8.0', '8.2'] as const;
export const V3_VERSIONS = ['5.0', '5.2', '5.4', '6.0', '6.2', '6.4'] as const;

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

interface VersionRegistries {
  calls: Record<string, NodeHook>;
  rules: Record<string, RulesHook>;
  converter: Record<string, ConverterHook>;
}

/** Содержимое реестра версии: общие порты + партия V3 + версионные привязки. */
function versionRegistries(version: string): VersionRegistries {
  const calls: Record<string, NodeHook> = { ...nodeHooks };
  const rules: Record<string, RulesHook> = { ...sharedRulesHooks };
  const converter: Record<string, ConverterHook> = {};
  for (const [id, entry] of Object.entries(v3Calls)) {
    if (entry.versions.includes(version)) calls[id] = entry.hook;
  }
  for (const [id, entry] of Object.entries(v3Rules)) {
    if (entry.versions.includes(version)) rules[id] = entry.hook;
  }
  for (const [id, entry] of Object.entries(v3Converter)) {
    if (entry.versions.includes(version)) converter[id] = entry.hook;
  }
  const media = mediaRulesHookByVersion[version];
  if (media) {
    calls['validateMediaTypeParameters@6a900ba3'] = (value, parent, path, api) =>
      validateMediaTypeParameters(value, parent, path, api, media);
  }
  const auth = authRulesHookByVersion[version];
  if (auth) {
    calls['validateAuthType@3feefadf'] = (value, parent, path, api) =>
      validateAuthType(value, parent, path, api, auth);
  }
  const widget = widgetRulesHookByVersion[version];
  if (widget) {
    calls['validateWidgetFieldValue@53163e02'] = (value, parent, path, api) =>
      validateWidgetFieldValue(value, parent, path, api, widget[1]);
    rules[widget[0]] = widget[1];
  }
  return { calls, rules, converter };
}

/**
 * Реестр для схемы версии. Партия 7.0+: общие порты (5.0-код, одинаковый во
 * всех версиях) плюс версионные widget-хуки. Партия 5.0–6.4 (карточка V3)
 * дополняет общие порты своими id и привязками builders.
 */
export function schemaHooks(version: string): HookRegistry {
  const { calls, rules, converter } = versionRegistries(version);
  return {
    has: (id) =>
      hasOwn(calls, id) || hasOwn(predicateHooks, id) || hasOwn(rules, id) || hasOwn(converter, id),
    call: (id, value, parent, path, api) =>
      hasOwn(calls, id) ? calls[id](value, parent, path, api) : null,
    predicate: (id, data, _parent, path) =>
      hasOwn(predicateHooks, id) ? predicateHooks[id](data, path) : null,
  };
}

/** Id хуков, известные реестру версии (для проверки сборки, см. scripts/check-schema-hooks.ts). */
export function schemaHookIds(version: string): Set<string> {
  const { calls, rules, converter } = versionRegistries(version);
  return new Set([
    ...Object.keys(calls),
    ...Object.keys(predicateHooks),
    ...Object.keys(rules),
    ...Object.keys(converter),
  ]);
}
