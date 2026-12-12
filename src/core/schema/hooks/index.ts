/**
 * Реестр хуков схем (контракт `HookRegistry`) для версий 7.0–8.2 (карточка V2).
 * Партия 6.0 и ниже – V3. Идентификаторы – `{"$fn": id}` из `schemas/*.json`
 * (см. `schemas/functions.json`); одинаковый PHP-код регистрируется под
 * несколькими id одним портом (hash reuse, правило карточки).
 */
import type {
  HookApi,
  HookRegistry,
  Rule,
  ValueMapNode,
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
import { getMediaTypeParametersExtendedRules, validateMediaTypeParameters } from './media';
import {
  getWidgetFieldValueExtendedRules70,
  getWidgetFieldValueExtendedRules80,
  validateWidgetFieldValue,
  type WidgetFieldRules,
} from './dashboards';
import { hasParentDiscoveryRule, notMqttGetKey } from './items';

type NodeHook = (
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
) => ValueNode;
type PredicateHook = (data: ValueMapNode, path: string) => boolean;
type RulesHook = (data: ValueMapNode) => Rule;

/** node-хуки (`preprocessor`, `ex_validate`), общие для всех версий 7.0+. */
const nodeHooks: Record<string, NodeHook> = {
  'transformZero2Array@1628f4d1': transformZero2Array,
  'validateGraphItems@ab117a21': validateGraphItems,
  'validateHttpPosts@a3d1deb6': validateHttpPosts,
  'validateMapElements@61e34327': validateMapElements,
  'validateMediaTypeParameters@6a900ba3': validateMediaTypeParameters,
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

/** ex_rules-id widget-строителей по версиям (5.2-версия – у V3). */
const widgetRulesHookByVersion: Record<string, [string, RulesHook]> = {
  '7.0': ['getWidgetFieldValueExtendedRules@bec0c34e', getWidgetFieldValueExtendedRules70],
  '7.2': ['getWidgetFieldValueExtendedRules@bec0c34e', getWidgetFieldValueExtendedRules70],
  '7.4': ['getWidgetFieldValueExtendedRules@bec0c34e', getWidgetFieldValueExtendedRules70],
  '8.0': ['getWidgetFieldValueExtendedRules@242d0223', getWidgetFieldValueExtendedRules80],
  '8.2': ['getWidgetFieldValueExtendedRules@242d0223', getWidgetFieldValueExtendedRules80],
};

export const V2_VERSIONS = ['7.0', '7.2', '7.4', '8.0', '8.2'] as const;

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Реестр для схемы версии. Партия 7.0+: общие порты (5.0-код, одинаковый во
 * всех версиях) плюс версионные widget-хуки. Версии <7.0 получают только
 * общую часть – их специфичные id дополнит V3.
 */
export function schemaHooks(version: string): HookRegistry {
  const widget = hasOwn(widgetRulesHookByVersion, version)
    ? widgetRulesHookByVersion[version]
    : undefined;
  const calls: Record<string, NodeHook> = { ...nodeHooks };
  const rules: Record<string, RulesHook> = { ...sharedRulesHooks };
  if (widget) {
    calls['validateWidgetFieldValue@53163e02'] = (value, parent, path, api) =>
      validateWidgetFieldValue(value, parent, path, api, widget[1]);
    rules[widget[0]] = widget[1];
  }
  return {
    has: (id) => hasOwn(calls, id) || hasOwn(predicateHooks, id) || hasOwn(rules, id),
    call: (id, value, parent, path, api) =>
      hasOwn(calls, id) ? calls[id](value, parent, path, api) : null,
    predicate: (id, data, _parent, path) =>
      hasOwn(predicateHooks, id) ? predicateHooks[id](data, path) : null,
  };
}

/** Id хуков, известные реестру версии (для проверки сборки, см. scripts/check-schema-hooks.ts). */
export function schemaHookIds(version: string): Set<string> {
  const widget = widgetRulesHookByVersion[version];
  return new Set([
    ...Object.keys(nodeHooks),
    ...(widget ? ['validateWidgetFieldValue@53163e02', widget[0]] : []),
    ...Object.keys(predicateHooks),
    ...Object.keys(sharedRulesHooks),
  ]);
}
