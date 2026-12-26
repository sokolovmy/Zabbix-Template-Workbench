/**
 * Реестр раскладок форм (карточка F2): вид узла модели → раскладка (контракт
 * F1). Реализованы все виды (F1 сессия 1 – item; Y5 – trigger, template,
 * discovery rule и прототипы).
 */
import type { FormKind, FormLayout } from '../../../docs/contracts/view';
import { itemLayout } from '../forms/item.layout';
import { itemPrototypeLayout } from '../forms/item-prototype.layout';
import { triggerLayout, triggerPrototypeLayout } from '../forms/trigger.layout';
import { templateLayout } from '../forms/template.layout';
import { discoveryRuleLayout, discoveryPrototypeLayout } from '../forms/discovery-rule.layout';
import { valuemapLayout, valuemapsLayout } from '../forms/valuemap.layout';
import { hostPrototypeLayout } from '../forms/host-prototype.layout';

/** Вид узла модели (контракт T1) → вид формы (контракт F1). */
export function formKindForNodeKind(nodeKind: string): FormKind | null {
  switch (nodeKind) {
    case 'item':
      return 'item';
    case 'item-prototype':
      return 'item-prototype';
    case 'trigger':
      return 'trigger';
    case 'trigger-prototype':
      return 'trigger-prototype';
    case 'template':
      return 'template';
    case 'lld':
      return 'discovery-rule';
    case 'discovery-prototype':
      return 'discovery-prototype';
    case 'host-prototype':
      return 'host-prototype';
    case 'valuemap':
      return 'valuemap';
    case 'valuemaps-root':
      return 'valuemaps';
    default:
      return null;
  }
}

/** Раскладка для вида формы; null – раскладка ещё не реализована. */
export function layoutForKind(kind: FormKind): FormLayout | null {
  switch (kind) {
    case 'item':
      return itemLayout;
    case 'item-prototype':
      return itemPrototypeLayout;
    case 'trigger':
      return triggerLayout;
    case 'trigger-prototype':
      return triggerPrototypeLayout;
    case 'template':
      return templateLayout;
    case 'discovery-rule':
      return discoveryRuleLayout;
    case 'discovery-prototype':
      return discoveryPrototypeLayout;
    case 'host-prototype':
      return hostPrototypeLayout;
    case 'valuemap':
      return valuemapLayout;
    case 'valuemaps':
      return valuemapsLayout;
  }
}
