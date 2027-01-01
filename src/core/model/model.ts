/**
 * Модель дерева объектов (контракт T1): строится из AST (контракт P1).
 *
 * Текст – единственная модель данных: узлы не хранят значений, только `id`,
 * тип, имя, диапазон в тексте и привязанные ошибки. ID стабилен между
 * перестроениями: UUID объекта (5.4+), иначе `тип:шаблон:ключ` (5.0/5.2).
 *
 * Структура строго по «Решениям по редактору»:
 *   Шаблоны → <шаблон> → Items / Triggers / LLD → <LLD> → прототипы
 *   Value maps (только 5.0 и 5.2, где они глобальные)
 * Graphs, dashboards и screens не показываются.
 */
import type {
  AstDocumentNode,
  AstMappingNode,
  AstNode,
  AstSequenceNode,
  AstScalarNode,
} from '../../contracts/ast';
import type {
  BuildModel,
  FindNode,
  ModelNode,
  ModelNodeKind,
  ModelRange,
  RevealRange,
  TemplateModel,
} from '../../contracts/model';
import { parseDocument } from '../document';

/** Ссылка на AST-узел с его охватом в тексте. */
interface AstRef {
  node: AstNode;
  range: ModelRange | null;
}

function isMapping(node: AstNode): node is AstMappingNode {
  return node.kind === 'mapping';
}

function isSequence(node: AstNode): node is AstSequenceNode {
  return node.kind === 'sequence';
}

function isScalar(node: AstNode): node is AstScalarNode {
  return node.kind === 'scalar';
}

function astRef(node: AstNode): AstRef {
  if (node.kind === 'entry') {
    return { node, range: node.valueRange ?? { start: node.range.start, end: node.range.end } };
  }
  return { node, range: { start: node.range.start, end: node.range.end } };
}

function scalarString(node: AstNode): string {
  if (isScalar(node) && node.value !== null) return String(node.value);
  return '';
}

function entryKeyString(entry: { key: AstScalarNode }): string {
  return scalarString(entry.key);
}

function findEntryValue(mapping: AstMappingNode, key: string): AstRef | null {
  for (const entry of mapping.entries) {
    if (entryKeyString(entry) === key) return astRef(entry.value);
  }
  return null;
}

/** Последовательность по ключу: элементы mapping или sequence. */
function findSequence(mapping: AstMappingNode, key: string): AstRef[] {
  const ref = findEntryValue(mapping, key);
  if (!ref) return [];
  if (isSequence(ref.node)) return ref.node.items.map(astRef);
  if (isMapping(ref.node)) return ref.node.entries.map((e) => astRef(e.value));
  return [];
}

/** ID объекта: UUID из поля `uuid`, иначе `тип:шаблон:ключ`. */
function objectId(kind: ModelNodeKind, templateId: string, item: AstRef): string {
  if (isMapping(item.node)) {
    const uuid = findEntryValue(item.node, 'uuid');
    if (uuid && isScalar(uuid.node) && typeof uuid.node.value === 'string' && uuid.node.value) {
      return uuid.node.value;
    }
  }
  return `${kind}:${templateId}:${objectName(item)}`;
}

/** Имя объекта: `name`, иначе `template`, иначе `expression`. */
function objectName(item: AstRef): string {
  if (!isMapping(item.node)) return '';
  for (const key of ['name', 'template', 'expression']) {
    const ref = findEntryValue(item.node, key);
    if (ref && isScalar(ref.node) && ref.node.value !== null) {
      return String(ref.node.value);
    }
  }
  return '';
}

/** Диапазон для перехода к тексту: строка имени объекта, иначе охват узла. */
function revealRangeFor(item: AstRef): ModelRange | null {
  if (item.range === null) return null;
  if (isMapping(item.node)) {
    for (const key of ['name', 'template', 'expression']) {
      const entry = item.node.entries.find((e) => entryKeyString(e) === key);
      if (entry && entry.keyRange) {
        return { start: entry.keyRange.start, end: entry.keyRange.end };
      }
    }
  }
  return item.range;
}

/**
 * Привязка корневых триггеров к шаблону по выражениям: `/Шаблон/ключ` в
 * `expression` должен совпадать с именем шаблона. Возвращает `templateId`
 * или null (без привязки).
 */
function linkRootTrigger(
  trigger: AstRef,
  templates: { id: string; names: string[] }[],
): string | null {
  if (!isMapping(trigger.node)) return null;
  const exprRef = findEntryValue(trigger.node, 'expression');
  if (!exprRef || !isScalar(exprRef.node) || typeof exprRef.node.value !== 'string') {
    return null;
  }
  // Имя шаблона может быть внутри функции: `min(/Шаблон/ключ,5m)`.
  // Ищем первое вхождение `/Имя/` для каждого имени шаблона.
  for (const t of templates) {
    for (const name of t.names) {
      if (name && exprRef.node.value.includes(`/${name}/`)) return t.id;
    }
  }
  return null;
}

/** Диапазон ключа записи `key` в mapping (для узлов-групп дерева). */
function keyRangeOf(node: AstNode | null | undefined, key: string): ModelRange | null {
  if (!node || node.kind !== 'mapping') return null;
  const entry = node.entries.find((e) => String(e.key.value) === key);
  return entry ? { start: entry.key.range.start, end: entry.key.range.end } : null;
}

interface Builder {
  nodes: Map<string, ModelNode>;
  roots: string[];
  add: (
    id: string,
    kind: ModelNodeKind,
    label: string,
    range: ModelRange | null,
    parent: string | null,
    extra?: Partial<ModelNode>,
  ) => ModelNode;
}

function severityOf(ref: AstRef): { priority: string } {
  const found = isMapping(ref.node) ? findEntryValue(ref.node, 'priority') : null;
  return {
    priority: found && isScalar(found.node) ? String(found.node.value) : 'NOT_CLASSIFIED',
  };
}

function makeBuilder(): Builder {
  const nodes = new Map<string, ModelNode>();
  const roots: string[] = [];
  return {
    nodes,
    roots,
    add(id, kind, label, range, parent, extra) {
      const node: ModelNode = {
        id,
        kind,
        label,
        range,
        children: [],
        parent,
        diagnostics: [],
        ...extra,
      };
      nodes.set(id, node);
      if (parent !== null) {
        const p = nodes.get(parent);
        if (p) p.children.push(id);
      } else {
        roots.push(id);
      }
      return node;
    },
  };
}

/** Построить модель из AST. */
function buildFromAst(document: AstDocumentNode, version: string | null): TemplateModel {
  const b = makeBuilder();
  const { add, nodes, roots } = b;

  const root = document.root;
  const zabbixExport = isMapping(root) ? findEntryValue(root, 'zabbix_export') : null;
  const exportMap = zabbixExport && isMapping(zabbixExport.node) ? zabbixExport.node : null;

  const templatesRootId = 'templates-root';
  add(templatesRootId, 'templates-root', 'Templates', keyRangeOf(exportMap, 'templates'), null);

  const templates: { id: string; names: string[] }[] = [];
  if (exportMap) {
    for (const tplRef of findSequence(exportMap, 'templates')) {
      const tplId = objectId('template', '', tplRef);
      const tplName = objectName(tplRef);
      add(tplId, 'template', tplName || '<unnamed>', revealRangeFor(tplRef), templatesRootId);
      const names = new Set<string>();
      if (isMapping(tplRef.node)) {
        for (const key of ['name', 'template']) {
          const ref = findEntryValue(tplRef.node, key);
          if (ref && isScalar(ref.node) && ref.node.value !== null) {
            names.add(String(ref.node.value));
          }
        }
      }
      templates.push({ id: tplId, names: [...names] });
      if (!isMapping(tplRef.node)) continue;

      // Items
      const itemsRefs = findSequence(tplRef.node, 'items');
      if (itemsRefs.length > 0) {
        const itemsId = `${tplId}:items`;
        add(itemsId, 'items', 'Items', keyRangeOf(tplRef.node, 'items'), tplId);
        for (const itemRef of itemsRefs) {
          const itemId = objectId('item', tplId, itemRef);
          add(itemId, 'item', objectName(itemRef) || '<unnamed>', revealRangeFor(itemRef), itemsId);
          if (!isMapping(itemRef.node)) continue;
        }
      }

      // Все триггеры шаблона – одна ветка, где бы они ни были записаны.
      const nested = itemsRefs.flatMap((ref) =>
        isMapping(ref.node) ? findSequence(ref.node, 'triggers') : [],
      );
      const tplTriggers = [...findSequence(tplRef.node, 'triggers'), ...nested];
      if (tplTriggers.length > 0) {
        const tplTrigId = `${tplId}:triggers`;
        add(tplTrigId, 'triggers', 'Triggers', keyRangeOf(tplRef.node, 'triggers'), tplId);
        for (const trigRef of tplTriggers) {
          const trigId = objectId('trigger', tplId, trigRef);
          if (nodes.has(trigId)) continue;
          add(
            trigId,
            'trigger',
            objectName(trigRef) || '<unnamed>',
            revealRangeFor(trigRef),
            tplTrigId,
            severityOf(trigRef),
          );
        }
      }

      // LLD
      const lldRefs = findSequence(tplRef.node, 'discovery_rules');
      if (lldRefs.length > 0) {
        const lldRootId = `${tplId}:lld`;
        add(lldRootId, 'lld', 'LLD', keyRangeOf(tplRef.node, 'discovery_rules'), tplId);
        for (const lldRef of lldRefs) {
          buildLld(lldRef, lldRootId, tplId, b);
        }
      }
    }
  }

  // Корневые triggers файла (привязка по выражениям)
  if (exportMap) {
    for (const trigRef of findSequence(exportMap, 'triggers')) {
      const trigId = objectId('trigger', '', trigRef);
      if (nodes.has(trigId)) continue;
      const linkedTpl = linkRootTrigger(trigRef, templates);
      if (linkedTpl) {
        const tplTrigId = `${linkedTpl}:triggers`;
        if (!nodes.has(tplTrigId)) {
          add(tplTrigId, 'triggers', 'Triggers', keyRangeOf(exportMap, 'triggers'), linkedTpl);
        }
        add(
          trigId,
          'trigger',
          objectName(trigRef) || '<unnamed>',
          revealRangeFor(trigRef),
          tplTrigId,
          severityOf(trigRef),
        );
      } else {
        const unlinkedId = `${trigId}:unlinked`;
        add(
          unlinkedId,
          'triggers',
          'Unlinked',
          keyRangeOf(exportMap, 'triggers'),
          templatesRootId,
          {
            unlinked: true,
          },
        );
        add(
          trigId,
          'trigger',
          objectName(trigRef) || '<unnamed>',
          revealRangeFor(trigRef),
          unlinkedId,
          severityOf(trigRef),
        );
      }
    }
  }

  // Value maps (только 5.0 и 5.2, где они глобальные)
  if (version === '5.0' || version === '5.2') {
    if (exportMap) {
      const vmRefs = findSequence(exportMap, 'value_maps');
      // Ветка есть и пустой: через неё создаётся первый value map.
      {
        const vmRootId = 'valuemaps-root';
        add(vmRootId, 'valuemaps-root', 'Value maps', keyRangeOf(exportMap, 'value_maps'), null);
        for (const vmRef of vmRefs) {
          add(
            objectId('valuemap', '', vmRef),
            'valuemap',
            objectName(vmRef) || '<unnamed>',
            revealRangeFor(vmRef),
            vmRootId,
          );
        }
      }
    }
  }

  return { version, nodes, roots, parseErrors: [] };
}

/**
 * Рекурсивное построение LLD-узла и его прототипов (включая вложенные
 * Discovery prototypes 7.4+). `kind` – 'discovery-prototype' для вложенных
 * правил (иначе узел с тем же UUID перезаписался бы узлом 'lld').
 */
function buildLld(
  lldRef: AstRef,
  lldRootId: string,
  tplId: string,
  b: Builder,
  kind: ModelNodeKind = 'lld',
): void {
  const { add } = b;
  const lldId = objectId(kind, tplId, lldRef);
  add(lldId, kind, objectName(lldRef) || '<unnamed>', revealRangeFor(lldRef), lldRootId);
  if (!isMapping(lldRef.node)) return;

  const sections: [string, ModelNodeKind, string][] = [
    ['item_prototypes', 'item-prototype', 'Item prototypes'],
    ['trigger_prototypes', 'trigger-prototype', 'Trigger prototypes'],
    ['host_prototypes', 'host-prototype', 'Host prototypes'],
  ];
  for (const [key, kind, label] of sections) {
    const refs = findSequence(lldRef.node, key);
    if (key === 'trigger_prototypes') {
      // Записанные внутри прототипов метрик – сюда же.
      for (const item of findSequence(lldRef.node, 'item_prototypes')) {
        if (isMapping(item.node)) refs.push(...findSequence(item.node, 'trigger_prototypes'));
      }
    }
    if (refs.length === 0) continue;
    const secId = `${lldId}:${key}`;
    add(
      secId,
      kind.replace(/-prototype$/, '-prototypes') as ModelNodeKind,
      label,
      keyRangeOf(lldRef.node, key),
      lldId,
    );
    for (const ref of refs) {
      add(
        objectId(kind, tplId, ref),
        kind,
        objectName(ref) || '<unnamed>',
        revealRangeFor(ref),
        secId,
        kind === 'trigger-prototype' ? severityOf(ref) : undefined,
      );
    }
  }

  const discRefs = findSequence(lldRef.node, 'discovery_prototypes');
  if (discRefs.length > 0) {
    const discSecId = `${lldId}:discovery_prototypes`;
    add(
      discSecId,
      'discovery-prototypes',
      'Discovery prototypes',
      keyRangeOf(lldRef.node, 'discovery_prototypes'),
      lldId,
    );
    for (const ref of discRefs) {
      buildLld(ref, discSecId, tplId, b, 'discovery-prototype');
    }
  }
}

/**
 * `buildModel`: парсинг (формат – из документа) + модель. Диагностики
 * (значки) подключает `src/extension/tree.ts` через `attachDiagnostics`.
 */
export const buildModel: BuildModel = (text, schemasDir, format) => {
  const info = parseDocument(text, format);
  const model = buildFromAst(info.document, info.version);
  model.parseErrors = info.errors.map((e) => ({ message: e.message, line: e.line }));
  return model;
};

/** `findNode`: поиск по имени (регистронезависимый, подстрока). */
export const findNode: FindNode = (model, query) => {
  const q = query.toLowerCase();
  for (const node of model.nodes.values()) {
    if (node.label.toLowerCase().includes(q)) return node.id;
  }
  return null;
};

/** `revealRange`: диапазон для перехода к тексту. */
export const revealRange: RevealRange = (model, id) => {
  return model.nodes.get(id)?.range ?? null;
};

/**
 * Привязать коды диагностик к узлам по диапазону (узел, чей охват содержит
 * диапазон ошибки). Вызывается из extension (у него есть валидатор).
 */
export function attachDiagnostics(
  model: TemplateModel,
  diagnostics: { code: string; range: { start: number; end: number } | null }[],
): void {
  for (const diag of diagnostics) {
    if (!diag.range) continue;
    for (const node of model.nodes.values()) {
      if (node.range && node.range.start <= diag.range.start && node.range.end >= diag.range.end) {
        if (!node.diagnostics.includes(diag.code)) node.diagnostics.push(diag.code);
        break;
      }
    }
  }
}
