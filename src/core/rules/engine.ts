import type {
  Diagnostic,
  DiagnosticCode,
  HookApi,
  MultipleCondition,
  Rule,
  RuleFn,
  RuleValidationResult,
  ValidateContext,
  ValueMapNode,
  ValueNode,
  ValueScalar,
} from '../../../docs/contracts/diagnostics';
import { XML, isRuleFn } from '../../../docs/contracts/diagnostics';

const MAX_DIAGNOSTICS = 200;
const MAX_DEPTH = 128;

/** `_s()` из gettextwrapper.inc.php: подстановка `%1$s`, `%2$s`, … */
function fmt(template: string, ...args: string[]): string {
  return template.replace(/%(\d+)\$s/g, (_m, n: string) => args[Number(n) - 1] ?? '');
}

const MSG = {
  invalidTag: 'Invalid tag "%1$s": %2$s.',
  scalarExpected: 'a character string is expected',
  arrayExpected: 'an array is expected',
  unexpectedTag: 'unexpected tag "%1$s"',
  missingTag: 'the tag "%1$s" is missing',
  unexpectedConstant: 'unexpected constant "%1$s"',
  incorrectMultiple: 'Incorrect XML_MULTIPLE validation rules.',
  internalError: 'Internal error.',
  unknownHook: 'Hook "%1$s" is not available.',
};

/** Строковое представление скаляра в стиле PHP (для сравнений и сообщений). */
function phpStr(value: ValueScalar): string {
  if (typeof value === 'string') return value;
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? '1' : '';
  return String(value);
}

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** Own-property lookup: ключи шаблона вроде `constructor` не должны попадать в прототип. */
function own<K>(o: Record<string, K>, k: string): K | undefined {
  return hasOwn(o, k) ? o[k] : undefined;
}

function scalar(value: ValueScalar, range: ValueNode['range']): ValueNode {
  return { kind: 'scalar', value, range };
}

/** `join((path === '/' ? path : path.'/').$tag)` из doValidateRecursive. */
function joinPath(path: string, tag: string): string {
  return (path === '/' ? path : `${path}/`) + tag;
}

/** `array $data` в PHP передаётся по ссылке; здесь – внутренний working copy. */
class WorkingMap {
  readonly entries: Map<string, ValueNode>;
  readonly keys: string[];
  /** Охват исходного узла в тексте (null – синтезирован); диапазон fallback. */
  readonly range: ValueNode['range'];
  /** Диапазон ключа записи, из которой получен исходный узел (X1). */
  readonly keyRange: ValueNode['range'];
  /** Диапазоны ключей записей исходного map (null – недоступен). */
  readonly keyRanges: Map<string, ValueNode['range']> | null;

  private constructor(
    entries: Map<string, ValueNode>,
    keys: string[],
    range: ValueNode['range'],
    keyRange: ValueNode['range'],
    keyRanges: Map<string, ValueNode['range']> | null,
  ) {
    this.entries = entries;
    this.keys = keys;
    this.range = range;
    this.keyRange = keyRange;
    this.keyRanges = keyRanges;
  }

  static from(node: ValueNode): WorkingMap | null {
    if (node.kind === 'map')
      return new WorkingMap(
        new Map(node.entries),
        [...node.keys],
        node.range,
        node.keyRange ?? null,
        node.keyRanges ?? null,
      );
    if (node.kind === 'list') {
      const entries = new Map<string, ValueNode>();
      node.items.forEach((item, i) => entries.set(String(i), item));
      return new WorkingMap(entries, [...entries.keys()], node.range, node.keyRange ?? null, null);
    }
    if (node.value === '')
      return new WorkingMap(new Map(), [], node.range, node.keyRange ?? null, null); // PHP: `''` → `[]`
    return null;
  }

  get(key: string): ValueNode | undefined {
    return this.entries.get(key);
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  set(key: string, value: ValueNode): void {
    if (!this.entries.has(key)) this.keys.push(key);
    this.entries.set(key, value);
  }
}

/**
 * Порт `CImportValidatorGeneral` (doValidateRecursive / getResultRule /
 * multipleRuleMatched). Отличия от PHP, заданные карточкой V1:
 * вместо throw собираются все `Diagnostic`; входные данные не мутируются –
 * подстановка дефолтов и результаты хуков живут в рабочем копированном узле.
 */
class Engine {
  private readonly ctx: ValidateContext;
  private readonly diagnostics: Diagnostic[] = [];
  private complete = true;
  /** Охват узла, на котором сейчас стоит хук; диапазон для `api.error` (X1). */
  private currentRange: ValueNode['range'] = null;

  /** Сервис для хуков (контракт `HookApi`): doValidate из хука и throw-ошибки. */
  private readonly api: HookApi = {
    validate: (rule, data, path) => {
      this.validate(rule, data, null, path, 0);
    },
    error: (path, inner, code, tag) => {
      this.fail(code, path, inner, tag ?? null, this.currentRange);
    },
  };

  constructor(ctx: ValidateContext) {
    this.ctx = ctx;
  }

  run(rule: Rule, data: ValueNode, path: string): RuleValidationResult {
    this.validate(rule, data, null, path, 0);
    return {
      diagnostics: [...this.diagnostics],
      hasErrors: this.diagnostics.some((d) => d.severity === 'error'),
      complete: this.complete,
    };
  }

  private report(
    code: DiagnosticCode,
    message: string,
    path: string,
    tag: string | null,
    range: ValueNode['range'],
    fn?: string,
  ): void {
    if (this.diagnostics.length >= MAX_DIAGNOSTICS) {
      this.complete = false;
      return;
    }
    const severity: Diagnostic['severity'] =
      code === 'internal-error' || code === 'unknown-hook' || code === 'incorrect-multiple-rule'
        ? 'info'
        : 'error';
    this.diagnostics.push({
      code,
      severity,
      message,
      path,
      tag,
      range,
      ...(fn ? { fn } : {}),
    });
  }

  /** Сообщение `Invalid tag "path": ….` как у `throw new Exception(_s(...))`. */
  private fail(
    code: DiagnosticCode,
    path: string,
    inner: string,
    tag: string | null,
    range: ValueNode['range'],
  ): void {
    this.report(code, fmt(MSG.invalidTag, path, inner), path, tag, range);
  }

  private internal(path: string, range: ValueNode['range']): void {
    this.complete = false;
    this.report('internal-error', MSG.internalError, path, null, range);
  }

  /**
   * Порт `doValidateRecursive`. Возвращает итоговый узел: в PHP `preprocessor`
   * и `ex_validate` присваивают результат в &$data, т.е. изменение видно
   * родителю; здесь движок делает то же самое в рабочем копированном узле.
   */
  private validate(
    rules: Rule,
    data: ValueNode,
    parentData: WorkingMap | null,
    path: string,
    depth: number,
  ): ValueNode {
    if (depth > MAX_DEPTH) {
      this.internal(path, data.range);
      return data;
    }
    let node = data;
    if (rules.preprocessor) {
      node = this.callNodeHook(rules.preprocessor, node, parentData, path) ?? node;
    }

    if (rules.type & XML.STRING) {
      // validateString: в PHP проходит только is_string.
      if (node.kind !== 'scalar' || typeof node.value !== 'string') {
        this.fail('scalar-expected', path, MSG.scalarExpected, null, node.range);
      } else {
        this.validateConstant(node.value, rules, path, node.range);
      }
    } else if (rules.type & XML.ARRAY) {
      this.validateArray(rules, node, path, depth);
    } else if (rules.type & XML.INDEXED_ARRAY) {
      this.validateIndexedArray(rules, node, path, depth);
    }

    if (rules.ex_validate) {
      node = this.callNodeHook(rules.ex_validate, node, parentData, path) ?? node;
    }
    return node;
  }

  /** Порт `validateConstant`: значение файла сверяется с именами (`array_values`). */
  private validateConstant(
    value: string,
    rules: Rule,
    path: string,
    range: ValueNode['range'],
  ): void {
    if (rules.in && !Object.values(rules.in).includes(value)) {
      this.fail('unexpected-constant', path, fmt(MSG.unexpectedConstant, value), null, range);
    }
  }

  /** Ветка `XML_ARRAY` из doValidateRecursive. */
  private validateArray(rules: Rule, data: ValueNode, path: string, depth: number): void {
    const map = WorkingMap.from(data);
    if (!map) {
      this.fail('array-expected', path, MSG.arrayExpected, null, data.range);
      return;
    }
    const tagRules = (rules.rules ?? {}) as Record<string, Rule>;

    if (rules.check_unexpected !== false) {
      for (const tag of map.keys) {
        if (!hasOwn(tagRules, tag)) {
          // Лишний тег – диапазон ключа записи (X1).
          this.fail(
            'unexpected-tag',
            path,
            fmt(MSG.unexpectedTag, tag),
            tag,
            map.keyRanges?.get(tag) ?? map.get(tag)?.range ?? null,
          );
        }
      }
    }

    // PHP обходит $rules['rules'] в порядке схемы: подставленные дефолты
    // попадают в валидацию, если тег ещё не пройден.
    for (const [tag, rawRule] of Object.entries(tagRules)) {
      this.validateTag(tag, rawRule, map, tagRules, path, depth);
    }
  }

  private validateTag(
    tag: string,
    rawRule: Rule,
    data: WorkingMap,
    siblings: Record<string, Rule>,
    path: string,
    depth: number,
  ): void {
    const tagRules = this.getResultRule(rawRule, data, siblings, path);
    if (!tagRules || tagRules.type & XML.IGNORE_TAG) return;

    if (tagRules.import && !this.ctx.preview) {
      const result = this.callNodeHook(tagRules.import, this.snapshot(data)!, data, path);
      if (result) data.set(tag, result);
    }

    const child = data.get(tag);
    if (child !== undefined) {
      const out = this.validate(tagRules, child, data, joinPath(path, tag), depth + 1);
      if (out !== child) data.set(tag, out);
      return;
    }

    let required = (tagRules.type & XML.REQUIRED) !== 0;
    if (!required && tagRules.ex_required) {
      required = this.callPredicate(tagRules.ex_required, data, path) === true;
    }
    if (required) {
      // Нет обязательного тега – ключ родителя (X1), иначе охват родителя.
      this.fail('missing-tag', path, fmt(MSG.missingTag, tag), tag, data.keyRange ?? data.range);
    }
  }

  /** Ветка `XML_INDEXED_ARRAY` из doValidateRecursive. */
  private validateIndexedArray(rules: Rule, data: ValueNode, path: string, depth: number): void {
    const map = WorkingMap.from(data);
    if (!map) {
      this.fail('array-expected', path, MSG.arrayExpected, null, data.range);
      return;
    }
    const set = (rules.rules ?? {}) as Record<string, Rule>;
    const prefix = rules.prefix ?? '';
    const itemRule = own(set, prefix);
    if (!itemRule) {
      this.internal(path, data.range);
      return;
    }

    // Проверка обязательного extra-тега – до обхода элементов, как в PHP.
    if (rules.extra !== undefined) {
      if (!map.has(rules.extra) && (own(set, rules.extra)?.type ?? 0) & XML.REQUIRED) {
        this.fail(
          'missing-tag',
          path,
          fmt(MSG.missingTag, rules.extra),
          rules.extra,
          data.keyRange ?? data.range,
        );
      }
    }

    let index = 0;
    for (const tag of [...map.keys]) {
      const value = map.get(tag);
      if (!value) continue;

      if (rules.extra !== undefined && tag === rules.extra) {
        const out = this.validate(set[tag]!, value, map, joinPath(path, tag), depth + 1);
        if (out !== value) map.set(tag, out);
        continue;
      }

      if (this.ctx.strict && !this.isIndexedKeyValid(map, tag, prefix, index)) {
        this.fail(
          'unexpected-tag',
          path,
          fmt(MSG.unexpectedTag, tag),
          tag,
          map.keyRanges?.get(tag) ?? value.range,
        );
        continue;
      }

      index++;
      const out = this.validate(
        itemRule,
        value,
        map,
        `${joinPath(path, prefix)}(${index})`,
        depth + 1,
      );
      if (out !== value) map.set(tag, out);
    }
  }

  private isIndexedKeyValid(map: WorkingMap, tag: string, prefix: string, index: number): boolean {
    switch (this.ctx.format) {
      case 'xml':
        return tag === prefix + (index === 0 ? '' : String(index)) || tag === String(index);
      case 'yaml':
      case 'json':
        return /^[0-9]+$/.test(tag); // ctype_digit(strval($tag))
      default:
        return false;
    }
  }

  /** Порт `getResultRule`: раскрытие `XML_MULTIPLE` (цикл – вложенные MULTIPLE). */
  private getResultRule(
    tagRules: Rule,
    data: WorkingMap,
    parentRules: Record<string, Rule>,
    path: string,
  ): Rule | null {
    let current = tagRules;
    while (current.type & XML.MULTIPLE) {
      const branches = Array.isArray(current.rules) ? current.rules : null;
      if (!branches) {
        this.complete = false;
        this.report('incorrect-multiple-rule', MSG.incorrectMultiple, path, null, data.range);
        return null;
      }
      let matched: Rule | null = null;
      for (const branch of branches) {
        if (this.multipleRuleMatched(branch, data, parentRules, path)) {
          // PHP: $multiple_rule + array_intersect_key($tag_rules, ['default'])
          matched = {
            ...branch,
            type: (current.type & XML.REQUIRED) | branch.type,
            ...(branch.default === undefined && current.default !== undefined
              ? { default: current.default }
              : {}),
          };
          break;
        }
      }
      if (!matched) {
        // Сообщение разработчику, не переводится (как в PHP).
        this.complete = false;
        this.report('incorrect-multiple-rule', MSG.incorrectMultiple, path, null, data.range);
        return null;
      }
      current = matched;
    }
    return current;
  }

  /** Порт `multipleRuleMatched`. */
  private multipleRuleMatched(
    branch: Rule,
    data: WorkingMap,
    parentRules: Record<string, Rule>,
    path: string,
  ): boolean {
    if (branch.else !== undefined) return true;

    const condition: MultipleCondition | undefined = branch.if;
    if (condition === undefined) return false;

    if (isRuleFn(condition)) {
      return this.callPredicate(condition, data, path) === true;
    }

    const fieldName = condition.tag;
    const present = data.get(fieldName);
    if (present !== undefined) {
      // in_array($value, $if['in']): сравнение по значениям (`«число → имя»`,
      // в файле стоят имена).
      const value = present.kind === 'scalar' ? phpStr(present.value) : '';
      return Object.values(condition.in).includes(value);
    }

    const fieldRule = own(parentRules, fieldName);
    if (!fieldRule) {
      this.internal(path, data.range);
      return false;
    }
    const tagRules = this.getResultRule(fieldRule, data, parentRules, path);
    if (!tagRules) return false;

    if (!this.ctx.preview) {
      const filled = this.defaultConstant(tagRules);
      if (filled !== undefined) data.set(fieldName, scalar(filled, null));
    }

    // array_key_exists($default, $if['in']): сверка числового ключа.
    return tagRules.default !== undefined && hasOwn(condition.in, phpStr(tagRules.default));
  }

  /** Имя константы по числовому `default`, как `$tag_rules['in'][$tag_rules['default']]`. */
  private defaultConstant(rules: Rule): string | undefined {
    if (rules.default === undefined) return undefined;
    const key = phpStr(rules.default);
    return rules.in ? (own(rules.in, key) ?? key) : key;
  }

  private hookKnown(fn: RuleFn, path: string, range: ValueNode['range']): boolean {
    if (this.ctx.hooks && this.ctx.hooks.has(fn.$fn)) return true;
    this.report('unknown-hook', fmt(MSG.unknownHook, fn.$fn), path, null, range, fn.$fn);
    return false;
  }

  private callNodeHook(
    fn: RuleFn,
    value: ValueNode,
    parent: WorkingMap | null,
    path: string,
  ): ValueNode | null {
    if (!this.hookKnown(fn, path, value.range)) return null;
    const prev = this.currentRange;
    this.currentRange = value.range;
    try {
      return this.ctx.hooks!.call(
        fn.$fn,
        value,
        parent ? this.snapshot(parent) : null,
        path,
        this.api,
      );
    } finally {
      this.currentRange = prev;
    }
  }

  private callPredicate(fn: RuleFn, data: WorkingMap, path: string): boolean | null {
    if (!this.hookKnown(fn, path, data.range)) return null;
    const prev = this.currentRange;
    this.currentRange = data.range;
    try {
      return this.ctx.hooks!.predicate(fn.$fn, this.snapshot(data), null, path, this.api);
    } finally {
      this.currentRange = prev;
    }
  }

  private snapshot(map: WorkingMap): ValueMapNode {
    return { kind: 'map', range: null, entries: new Map(map.entries), keys: [...map.keys] };
  }
}

export const validateRules = (
  rule: Rule,
  data: ValueNode,
  path: string,
  ctx: ValidateContext,
): RuleValidationResult => new Engine(ctx).run(rule, data, path);
