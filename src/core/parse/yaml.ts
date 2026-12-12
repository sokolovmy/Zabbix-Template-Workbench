/**
 * Порт Parser.php из Symfony YAML v5.1.3 (.zabbix/ui/vendor/symfony/yaml) с
 * построением AST (docs/contracts/ast.ts) вместо PHP-массива и с восстановлением
 * частичного дерева на недописанном тексте. Типизация скаляров и правила свёртки
 * строк – как Symfony; значения строк пост-обработаны по
 * CYamlImportReader::trimEmptyLine() (один завершающий "\n" убран).
 */
import type {
  AstDocumentNode,
  AstEntryNode,
  AstMappingNode,
  AstScalarNode,
  AstSequenceNode,
  ScalarValue,
  YamlParseResult,
} from '../../../docs/contracts/ast';
import {
  concatSource,
  evaluateBinaryScalar,
  implicitNull,
  InlineError,
  joinSource,
  lineSource,
  makeScalar,
  normalizeKey,
  parseInlineValue,
  parseScalarText,
  rtrimPhp,
  trimPhp,
  trimSpaces,
  type FlowValue,
  type ParseCtx,
  type RawScalar,
  type Source,
} from './inline';

interface BlockLine {
  /** Текст строки так, как его видит данный парсер (после дедента блока). */
  t: string;
  /** Индекс физической строки исходного текста. */
  src: number;
  /** Столбец начала t в физической строке. */
  col: number;
}

const QUOTED_DOUBLE = '"(?:[^"\\\\]*(?:\\\\.[^"\\\\]*)*)"';
const QUOTED_SINGLE = "'(?:[^']*(?:''[^']*)*)'";
const QUOTED = `(?:${QUOTED_DOUBLE}|${QUOTED_SINGLE})`;

const SEQ_RE = /^-(?:(?<ls>\s+)(?<v>.+))?$/;
const MAP_RE = new RegExp(
  `^(?<key>(?:![^\\s]+\\s+)?(?:${QUOTED}|(?:!(?!php\\/const:))?[^ '"\\[{!].*?)) *\\:(?:(?<gap>\\s+)(?<value>.+))?$`,
  'd',
);
const COMPACT_RE = new RegExp(`^(?:${QUOTED}|[^ '"\\[{].*?) *\\:(?:\\s+.+?)?\\s*$`);
const ANCHOR_RE = /^&([^ ]+) *(.*)/;
const BLOCK_HEADER_RE = /^(?:!([\w!.\/:-]+) +)?([|>])(\+|-|\d+|\+\d+|-\d+|\d+\+|\d+-)?( +#.*)?$/;
const LINE_TAG_RE = /^!([\w!.\/:-]+) *( +#.*)?$/;
const QUOTED_ONE_RE = /^(["']).*\1([ \t]*#.*)?$/;

class BlockParser {
  private nb = -1;
  private cur: BlockLine = { t: '', src: 0, col: 0 };

  constructor(
    private ctx: ParseCtx,
    private lines: BlockLine[],
    private isRoot: boolean,
  ) {}

  // ------------------------------------------------------------ курсор и строки

  private moveToNextLine(): boolean {
    if (this.nb >= this.lines.length - 1) return false;
    this.cur = this.lines[++this.nb];
    return true;
  }

  private moveToPreviousLine(): boolean {
    if (this.nb < 1) return false;
    this.cur = this.lines[--this.nb];
    return true;
  }

  private indentOf(l: BlockLine): number {
    if (l.t[0] !== ' ') return 0;
    let n = 0;
    while (n < l.t.length && l.t[n] === ' ') n++;
    return n;
  }

  private indent(): number {
    return this.indentOf(this.cur);
  }

  private isBlankLine(l: BlockLine): boolean {
    return l.t === '' || trimSpaces(l.t) === '';
  }

  private isBlank(): boolean {
    return this.isBlankLine(this.cur);
  }

  private isComment(t: string): boolean {
    const lt = t.replace(/^ +/, '');
    return lt !== '' && lt[0] === '#';
  }

  private isEmptyLine(l: BlockLine): boolean {
    return this.isBlankLine(l) || this.isComment(l.t);
  }

  private isEmpty(): boolean {
    return this.isEmptyLine(this.cur);
  }

  private isUnindentedCollectionLine(l: BlockLine): boolean {
    return l.t.startsWith('- ') || rtrimPhp(l.t) === '-';
  }

  private isUnindentedCollection(): boolean {
    return this.isUnindentedCollectionLine(this.cur);
  }

  private nextContentLine(): BlockLine | null {
    for (let k = this.nb + 1; k < this.lines.length; k++) {
      const l = this.lines[k];
      if (!this.isEmptyLine(l)) return l;
    }
    return null;
  }

  private isNextLineIndented(): boolean {
    const n = this.nextContentLine();
    if (!n) return false;
    return this.indentOf(n) > this.indent();
  }

  private isNextLineUnindentedCollection(): boolean {
    const n = this.nextContentLine();
    if (!n) return false;
    return this.indentOf(n) === this.indent() && this.isUnindentedCollectionLine(n);
  }

  // ----------------------------------------------------------------- позиции

  private lineStart(src: number): number {
    return this.ctx.lineStarts[src] ?? this.ctx.text.length;
  }

  /** Абсолютный offset конца содержимого строки (до перевода строки). */
  private lineEnd(src: number): number {
    return this.lineStart(src) + (this.ctx.lines[src]?.length ?? 0);
  }

  private abs(src: number, col: number): number {
    return Math.min(this.lineStart(src) + Math.max(col, 0), this.lineEnd(src) + 1);
  }

  private err(message: string, src: number, colStart: number, colEnd: number): void {
    const start = this.abs(src, colStart);
    const end = Math.max(this.abs(src, colEnd), start);
    this.ctx.errors.push({ message, range: { start, end }, line: src + 1 });
  }

  private lineSrc(l: BlockLine, t: string): Source {
    return lineSource(t, this.abs(l.src, l.col));
  }

  // -------------------------------------------------------------- разбор корня

  parse(): FlowValue | null {
    if (this.lines.length === 0) return null;
    this.nb = -1;
    this.cur = { t: '', src: 0, col: 0 };
    if (!this.moveToNextLine()) return null;
    while (this.isEmpty()) if (!this.moveToNextLine()) return null;
    // getLineTag первой строки: с флагами Symfony из Zabbix всегда ошибка.
    if (this.cur.t[0] === '!' && LINE_TAG_RE.test(this.cur.t)) {
      this.err(
        this.lineTagError(this.cur.t),
        this.cur.src,
        this.cur.col,
        this.cur.col + this.cur.t.length,
      );
      if (!this.moveToNextLine()) return null;
    }

    let context: 'mapping' | 'sequence' | null = null;
    const entries: AstEntryNode[] = [];
    const items: { node: FlowValue; dashAbs: number }[] = [];
    const issetKeys = new Set<string | number>();

    do {
      if (this.isEmpty()) continue;

      if (this.cur.t[0] === '\t') {
        this.err(
          'A YAML file cannot contain tabs as indentation.',
          this.cur.src,
          this.cur.col,
          this.cur.col + this.cur.t.length,
        );
        continue;
      }

      const lineStr = this.cur.t;
      const rmLine = rtrimPhp(lineStr);

      if (lineStr[0] === '-' && SEQ_RE.test(rmLine)) {
        if (context === 'mapping') {
          this.err(
            'You cannot define a sequence item when in a mapping.',
            this.cur.src,
            this.cur.col,
            this.cur.col + lineStr.length,
          );
          continue;
        }
        context = 'sequence';
        const m = SEQ_RE.exec(rmLine)!;
        let value = m.groups?.v;
        let valueCol = this.cur.col + 1 + (m.groups?.ls?.length ?? 0);
        let anchor: string | null = null;
        if (value !== undefined && value[0] === '&') {
          const am = ANCHOR_RE.exec(value);
          if (am) {
            anchor = am[1];
            value = am[2];
            valueCol += am[0].length - am[2].length;
            this.ctx.refsBeingParsed.push(anchor);
          }
        }
        if (value !== undefined && value[0] === '?' && value[1] === ' ') {
          this.err(
            'Complex mappings are not supported.',
            this.cur.src,
            this.cur.col,
            this.cur.col + lineStr.length,
          );
          continue;
        }
        const dashAbs = this.abs(this.cur.src, this.cur.col);
        let itemNode: FlowValue;
        if (
          value === undefined ||
          trimSpaces(value) === '' ||
          value.replace(/^ +/, '')[0] === '#'
        ) {
          const emb = this.getNextEmbedBlock(null, true);
          itemNode = this.subParse(emb) ?? implicitNull(dashAbs + 1);
        } else if (this.isLineTagInner(value.replace(/^ +/, ''), true)) {
          this.err(
            this.lineTagError(value.replace(/^ +/, '')),
            this.cur.src,
            this.cur.col,
            this.cur.col + lineStr.length,
          );
          this.getNextEmbedBlock(null, true);
          itemNode = implicitNull(dashAbs + 1);
        } else if (m.groups?.ls !== undefined && COMPACT_RE.test(this.trimTag(value))) {
          const valueAbs = this.abs(this.cur.src, valueCol);
          const blockLines: BlockLine[] = [{ t: value, src: this.cur.src, col: valueCol }];
          if (this.isNextLineIndented()) {
            blockLines.push(
              ...this.getNextEmbedBlock(this.indent() + (m.groups.ls?.length ?? 0) + 1, false),
            );
          }
          itemNode = this.subParse(blockLines) ?? implicitNull(valueAbs);
        } else {
          itemNode = this.parseValueStr(value!, this.cur.src, valueCol, 'sequence');
        }
        if (anchor !== null) {
          this.ctx.refs.set(anchor, scalarData(itemNode));
          this.ctx.refsBeingParsed.pop();
        }
        items.push({ node: itemNode, dashAbs });
        continue;
      }

      const mm = MAP_RE.exec(rmLine);
      if (
        mm &&
        mm.groups?.key !== undefined &&
        (mm.groups.key.indexOf(' #') === -1 || mm.groups.key[0] === '"' || mm.groups.key[0] === "'")
      ) {
        if (context === 'sequence') {
          this.err(
            'You cannot define a mapping item when in a sequence.',
            this.cur.src,
            this.cur.col,
            this.cur.col + lineStr.length,
          );
          continue;
        }
        context = 'mapping';
        const kSrc = this.cur.src;
        const kCol = this.cur.col;
        const keyText = mm.groups.key;
        const keyStart = mm.indices!.groups!.key![0];
        const keyEnd = mm.indices!.groups!.key![1];
        let keyRaw: RawScalar;
        try {
          keyRaw = parseScalarText(keyText, 0, null, true, this.ctx).raw;
        } catch (e) {
          this.err(inlMsg(e), kSrc, kCol + keyStart, kCol + keyEnd);
          continue;
        }
        const nk = normalizeKey(keyRaw.value, keyRaw.intLike);
        if (!nk.ok) {
          this.err(
            `${nk.kind === 'numeric' ? 'Numeric' : 'Non-string'} keys are not supported. Quote your evaluable mapping keys instead.`,
            kSrc,
            kCol + keyStart,
            kCol + keyEnd,
          );
          continue;
        }
        keyRaw.value = nk.value;

        const colonIdx = rmLine.indexOf(':', keyEnd);
        const colonAbs = this.abs(kSrc, colonIdx);
        let valueGroup = mm.groups?.value;
        let valueCol =
          mm.indices?.groups?.value !== undefined
            ? kCol + mm.indices.groups.value[0]
            : colonIdx + 1;
        let anchor: string | null = null;
        if (valueGroup !== undefined && valueGroup[0] === '&') {
          const am = ANCHOR_RE.exec(valueGroup);
          if (am) {
            anchor = am[1];
            valueGroup = am[2];
            valueCol += am[0].length - am[2].length;
            this.ctx.refsBeingParsed.push(anchor);
          }
        }
        const key = String(nk.value);

        let valueNode: FlowValue;
        const isTag = valueGroup !== undefined && this.isLineTagInner(valueGroup, true);
        if (isTag) {
          this.err(this.lineTagError(valueGroup!), kSrc, valueCol, kCol + lineStr.length);
          this.getNextEmbedBlock(null, false);
          valueNode = implicitNull(colonAbs + 1);
        } else if (key === '<<') {
          this.err('Merge keys are not supported.', kSrc, kCol + keyStart, kCol + keyEnd);
          valueNode = this.blockOrNull(colonAbs);
        } else if (valueGroup === undefined || valueGroup === '' || valueGroup[0] === '#') {
          valueNode = this.blockOrNull(colonAbs);
        } else {
          valueNode = this.parseValueStr(valueGroup, kSrc, valueCol, 'mapping');
        }

        const dataKey = typeof nk.value === 'number' ? nk.value : canonicalDataKey(key);
        if (issetKeys.has(dataKey)) {
          this.err(`Duplicate key "${key}" detected.`, kSrc, kCol, kCol + lineStr.length);
        }
        if (valueNode.kind === 'scalar' && valueNode.value !== null) issetKeys.add(dataKey);

        const keySrc = lineSource(keyText, this.abs(kSrc, kCol + keyStart));
        const keyNode = makeScalar(keyRaw, keySrc);
        const entry: AstEntryNode = {
          kind: 'entry',
          style: 'block',
          key: keyNode,
          value: valueNode,
          range: { start: keyNode.range.start, end: Math.max(valueNode.range.end, colonAbs + 1) },
          keyRange: keyNode.range,
          valueRange: valueNode.kind === 'scalar' && valueNode.implicit ? null : valueNode.range,
          parent: null,
        };
        keyNode.parent = entry;
        valueNode.parent = entry;
        entries.push(entry);
        if (anchor !== null) {
          this.ctx.refs.set(anchor, scalarData(valueNode));
          this.ctx.refsBeingParsed.pop();
        }
        continue;
      }

      if (lineStr[0] === '"' || lineStr[0] === "'") {
        if (context !== null) {
          this.err('Unable to parse.', this.cur.src, this.cur.col, this.cur.col + lineStr.length);
          continue;
        }
        return this.parseQuotedDocument();
      }

      if (lineStr[0] === '{' || lineStr[0] === '[') {
        if (context !== null) {
          this.err('Unable to parse.', this.cur.src, this.cur.col, this.cur.col + lineStr.length);
          continue;
        }
        const src =
          lineStr[0] === '{'
            ? this.lexInlineMappingQuick(this.lineSrc(this.cur, rmLine))
            : this.lexInlineSequenceAll(this.lineSrc(this.cur, rmLine));
        try {
          return parseInlineValue(src, this.ctx);
        } catch (e) {
          this.err(inlMsg(e), this.cur.src, this.cur.col, this.cur.col + lineStr.length);
          return (e as InlineError).partial ?? implicitNull(this.abs(this.cur.src, this.cur.col));
        }
      }

      if (lineStr === '---') {
        this.err(
          'Multiple documents are not supported.',
          this.cur.src,
          this.cur.col,
          this.cur.col + 3,
        );
        break;
      }

      if (lineStr.length > 1 && lineStr[0] === '?' && lineStr[1] === ' ') {
        this.err(
          'Complex mappings are not supported.',
          this.cur.src,
          this.cur.col,
          this.cur.col + lineStr.length,
        );
        continue;
      }

      const trimmedWhole = trimPhp(this.lines.map((l) => l.t).join('\n'));
      if (this.lines[0].t === trimmedWhole) {
        const first = this.lines[0];
        try {
          return parseInlineValue(this.lineSrc(first, first.t), this.ctx);
        } catch (e) {
          this.err(inlMsg(e), first.src, first.col, first.col + first.t.length);
          return implicitNull(this.abs(first.src, first.col));
        }
      }

      if (this.nb === 0) {
        const fb = this.fallbackMultilineString();
        if (fb !== null) return fb;
      }

      this.err('Unable to parse.', this.cur.src, this.cur.col, this.cur.col + lineStr.length);
    } while (this.moveToNextLine());

    if (context === 'sequence' && items.length > 0) return finishBlockSeq(items);
    if (context === 'mapping' && entries.length > 0) return finishBlockMap(entries);
    return null;
  }

  // -------------------------------------------------------------- утилиты веток

  private trimTag(v: string): string {
    if (v[0] === '!') {
      let n = 1;
      while (n < v.length && v[n] !== ' ' && v[n] !== '\r' && v[n] !== '\n') n++;
      return v.slice(1, n).replace(/^ +/, '');
    }
    return v;
  }

  private isLineTagInner(value: string, nextLineCheck: boolean): boolean {
    if (value === '' || value[0] !== '!') return false;
    if (!LINE_TAG_RE.test(value)) return false;
    if (nextLineCheck && !this.isNextLineIndented()) return false;
    return true;
  }

  private lineTagError(value: string): string {
    const m = LINE_TAG_RE.exec(value);
    const full = m ? '!' + m[1] : value;
    const inner = full.slice(1);
    if (inner !== '' && inner[0] === '!') return `The built-in tag "!${inner}" is not implemented.`;
    return `Tags support is not enabled. You must use the flag "Yaml::PARSE_CUSTOM_TAGS" to use "${full}".`;
  }

  private blockOrNull(colonAbs: number): FlowValue {
    if (!this.isNextLineIndented() && !this.isNextLineUnindentedCollection()) {
      return implicitNull(colonAbs + 1);
    }
    const emb = this.getNextEmbedBlock(null, false);
    return this.subParse(emb) ?? implicitNull(colonAbs + 1);
  }

  /** Порт parseBlock: под-парсер на собранных строках; ошибки – в общий ctx. */
  private subParse(lines: BlockLine[]): FlowValue | null {
    if (lines.length === 0) return null;
    return new BlockParser(this.ctx, lines, false).parse();
  }

  /**
   * Порт getNextEmbedBlock. При 'Indentation problem.' ошибка записывается,
   * блок обрывается перед проблемной строкой (частичное дерево).
   */
  private getNextEmbedBlock(indentation: number | null, inSequence = false): BlockLine[] {
    const oldLineIndentation = this.indent();
    if (!this.moveToNextLine()) return [];

    let newIndent: number | null;
    if (indentation === null) {
      let detected: number | null = null;
      let movements = 0;
      let eof = false;
      do {
        if (this.isEmpty()) {
          if (this.moveToNextLine()) movements++;
          else eof = true;
        } else {
          detected = this.indent();
        }
      } while (!eof && detected === null);
      for (let i = 0; i < movements; i++) this.moveToPreviousLine();

      if (detected === null) {
        newIndent = null;
      } else {
        newIndent = detected;
        if (!this.isEmpty() && newIndent === 0 && !this.isUnindentedCollection()) {
          this.err(
            'Indentation problem.',
            this.cur.src,
            this.cur.col,
            this.cur.col + this.cur.t.length,
          );
          return [];
        }
      }
    } else {
      newIndent = indentation;
    }

    const dedent = (l: BlockLine, n: number): BlockLine => {
      const take = Math.min(n, l.t.length);
      return { t: l.t.slice(n), src: l.src, col: l.col + take };
    };
    const data: BlockLine[] = [];
    if (this.indent() >= (newIndent ?? 0)) {
      data.push(dedent(this.cur, newIndent ?? 0));
    } else if (this.isEmpty()) {
      data.push({ t: this.cur.t, src: this.cur.src, col: this.cur.col });
    } else {
      this.moveToPreviousLine();
      return [];
    }

    if (inSequence && oldLineIndentation === newIndent && data[0].t[0] === '-') {
      this.moveToPreviousLine();
      return [];
    }

    let isItUnindentedCollection = this.isUnindentedCollection();
    let isItComment = this.isComment(this.cur.t);

    while (this.moveToNextLine()) {
      if (isItComment && !isItUnindentedCollection) {
        isItUnindentedCollection = this.isUnindentedCollection();
        isItComment = this.isComment(this.cur.t);
      }
      const indent = this.indent();
      if (
        isItUnindentedCollection &&
        !this.isBlank() &&
        !this.isUnindentedCollection() &&
        newIndent === indent
      ) {
        this.moveToPreviousLine();
        break;
      }
      if (this.isBlank()) {
        data.push(dedent(this.cur, newIndent ?? 0));
        continue;
      }
      if (indent >= (newIndent ?? 0)) {
        data.push(dedent(this.cur, newIndent ?? 0));
      } else if (this.isComment(this.cur.t)) {
        data.push({ t: this.cur.t, src: this.cur.src, col: this.cur.col });
      } else if (indent === 0) {
        this.moveToPreviousLine();
        break;
      } else {
        this.err(
          'Indentation problem.',
          this.cur.src,
          this.cur.col,
          this.cur.col + this.cur.t.length,
        );
        this.moveToPreviousLine();
        break;
      }
    }

    return data;
  }

  // ------------------------------------------------------------ parseValueStr

  private parseValueStr(
    value: string,
    src: number,
    col: number,
    context: 'mapping' | 'sequence',
  ): FlowValue {
    const ctx = this.ctx;
    const tokenEnd = this.abs(src, col + value.length);
    const tokenRange = { start: this.abs(src, col), end: tokenEnd };

    if (value[0] === '*') {
      const hashPos = value.indexOf('#');
      let ref: string;
      if (hashPos !== -1) {
        const len = hashPos - 2;
        ref = len >= 0 ? value.slice(1, 1 + len) : value.slice(1, Math.max(1, value.length + len));
      } else {
        ref = value.slice(1);
      }
      if (ref === '') {
        this.err('A reference must contain at least one character.', src, col, col + value.length);
        return implicitNull(this.abs(src, col));
      }
      if (!ctx.refs.has(ref)) {
        if (ctx.refsBeingParsed.includes(ref)) {
          this.err(
            `Circular reference [${ref}, ${ref}] detected for reference "${ref}".`,
            src,
            col,
            col + value.length,
          );
        } else {
          this.err(`Reference "${ref}" does not exist.`, src, col, col + value.length);
        }
        return implicitNull(this.abs(src, col));
      }
      const target = ctx.refs.get(ref) ?? null;
      return {
        kind: 'scalar',
        style: 'plain',
        value: target,
        implicit: false,
        range: tokenRange,
        valueRange: tokenRange,
        keyRange: null,
        parent: null,
      };
    }

    if (value[0] === '!' || value[0] === '|' || value[0] === '>') {
      const bh = BLOCK_HEADER_RE.exec(value);
      if (bh) {
        const tag = bh[1] ?? '';
        const modifiers = bh[3] ?? '';
        const chomping = modifiers.split(/\d+/).join('');
        const explicitIndent = Math.abs(parseInt(modifiers, 10) || 0);
        const node = this.parseBlockScalar(bh[2], chomping, explicitIndent, src, col, value.length);
        if (tag !== '' && tag !== '!') {
          if (tag === '!binary' && typeof node.value === 'string') {
            try {
              node.value = evaluateBinaryScalar(node.value);
            } catch (e) {
              this.err(inlMsg(e), src, col, col + value.length);
            }
          } else {
            this.err(
              `Tags support is not enabled. You must use the flag "Yaml::PARSE_CUSTOM_TAGS" to use "!${tag}".`,
              src,
              col,
              col + value.length,
            );
          }
        }
        return node;
      }
    }

    try {
      if (value !== '' && value[0] === '{') {
        return parseInlineValue(this.lexInlineMappingValue(value, src, col), ctx);
      }
      if (value !== '' && value[0] === '[') {
        return parseInlineValue(this.lexInlineSequenceValue(value, src, col), ctx);
      }

      const quotation = value !== '' && (value[0] === '"' || value[0] === "'") ? value[0] : null;
      if (quotation !== null && QUOTED_ONE_RE.test(value)) {
        return parseInlineValue(lineSource(value, this.abs(src, col)), ctx);
      }

      const parts: string[] = [value];
      const partMeta: { src: number; col: number }[] = [{ src, col }];
      while (this.moveToNextLine()) {
        if (quotation === null && this.indent() === 0) {
          this.moveToPreviousLine();
          break;
        }
        parts.push(trimPhp(this.cur.t));
        partMeta.push({ src: this.cur.src, col: this.cur.col });
        const escaped = this.cur.t.split('\\\\').join('').split('\\"').join('');
        if (escaped !== '' && escaped[escaped.length - 1] === quotation) break;
      }

      let text = '';
      const pos: number[] = [];
      let prevBlank = false;
      const pushTrimmed = (lineIdx: number) => {
        const raw = this.ctx.lines[partMeta[lineIdx].src] ?? '';
        const leading = raw.length - raw.replace(/^[\s]+/, '').length;
        const base =
          this.lineStart(partMeta[lineIdx].src) + Math.max(leading, partMeta[lineIdx].col);
        const t = parts[lineIdx];
        for (let k = 0; k < t.length; k++)
          pos.push(Math.min(base + k, this.lineEnd(partMeta[lineIdx].src) + 1));
      };
      // первая строка значения – без ведущейTrim-коррекции (col точный)
      for (let k = 0; k < parts[0].length; k++) pos.push(this.abs(src, col + k));
      text = parts[0];
      for (let i = 1; i < parts.length; i++) {
        if (parts[i] === '') {
          text += '\n';
          pos.push(this.lineEnd(partMeta[i].src) + 1);
          prevBlank = true;
        } else if (prevBlank) {
          const before = text.length;
          text += parts[i];
          pushTrimmed(i);
          pos.length = before + parts[i].length;
          prevBlank = false;
        } else {
          const before = text.length;
          text += ' ' + parts[i];
          pos.push(this.lineStart(partMeta[i].src));
          pushTrimmed(i);
          pos.length = before + 1 + parts[i].length;
          prevBlank = false;
        }
      }
      const joined: Source = { text, abs: (k: number) => (k < pos.length ? pos[k] : tokenEnd) };
      const parsed = parseInlineValue(joined, ctx);
      if (
        context === 'mapping' &&
        parsed.kind === 'scalar' &&
        typeof parsed.value === 'string' &&
        value[0] !== '"' &&
        value[0] !== "'" &&
        value[0] !== '[' &&
        value[0] !== '{' &&
        value[0] !== '!' &&
        parsed.value.includes(': ')
      ) {
        this.err(
          'A colon cannot be used in an unquoted mapping value.',
          src,
          col,
          col + value.length,
        );
      }
      return parsed;
    } catch (e) {
      if (e instanceof InlineError) {
        this.err(e.message, src, col, col + value.length);
        if (e.partial) return e.partial;
        if (e.eof) {
          const node: AstScalarNode = {
            kind: 'scalar',
            style: 'plain',
            value: trimPhp(value),
            implicit: false,
            range: tokenRange,
            valueRange: tokenRange,
            keyRange: null,
            parent: null,
          };
          return node;
        }
      } else {
        this.err(String((e as Error)?.message ?? e), src, col, col + value.length);
      }
      return implicitNull(this.abs(src, col));
    }
  }

  // ---------------------------------------------------------- block scalar

  private parseBlockScalar(
    style: string,
    chomping: string,
    indentation: number,
    headerSrc: number,
    headerCol: number,
    headerLen: number,
  ): AstScalarNode {
    const ctx = this.ctx;
    const body: BlockLine[] = [];
    let notEOF = this.moveToNextLine();
    if (!notEOF) {
      const at = this.abs(headerSrc, headerCol + headerLen);
      return {
        kind: 'scalar',
        style: style === '>' ? 'folded' : 'literal',
        value: '',
        implicit: false,
        range: { start: this.abs(headerSrc, headerCol), end: at },
        valueRange: { start: at, end: at },
        keyRange: null,
        parent: null,
      };
    }
    let isBlank = this.isBlank();
    while (notEOF && isBlank) {
      const passedBlank: BlockLine = { t: '', src: this.cur.src, col: this.cur.col };
      notEOF = this.moveToNextLine();
      if (notEOF) {
        body.push(passedBlank);
        isBlank = this.isBlank();
      }
    }
    let indent = indentation;
    if (indent === 0) {
      let n = 0;
      while (n < this.cur.t.length && this.cur.t[n] === ' ') n++;
      indent = n;
    }
    if (indent > 0) {
      while (notEOF && (isBlank || this.cur.t.slice(0, indent) === ' '.repeat(indent))) {
        if (isBlank && this.cur.t.length > indent) {
          body.push({ t: this.cur.t.slice(indent), src: this.cur.src, col: this.cur.col + indent });
        } else if (isBlank) {
          body.push({
            t: '',
            src: this.cur.src,
            col: this.cur.col + Math.min(indent, this.cur.t.length),
          });
        } else {
          body.push({ t: this.cur.t.slice(indent), src: this.cur.src, col: this.cur.col + indent });
        }
        notEOF = this.moveToNextLine();
        if (notEOF) isBlank = this.isBlank();
      }
    } else if (notEOF) {
      body.push({ t: '', src: this.cur.src, col: this.cur.col });
    }

    if (notEOF) {
      const prev = body.length > 0 ? body[body.length - 1] : this.cur;
      body.push({ t: '', src: prev.src, col: prev.col });
      this.moveToPreviousLine();
    } else if (!(this.cur.src >= ctx.totalLines - 1)) {
      const prev = body.length > 0 ? body[body.length - 1] : this.cur;
      body.push({ t: '', src: prev.src, col: prev.col });
    }

    let text: string;
    if (style === '>') {
      text = '';
      let prevIndented = false;
      let prevBlank = false;
      for (let i = 0; i < body.length; i++) {
        const bl = body[i].t;
        if (bl === '') {
          text += '\n';
          prevIndented = false;
          prevBlank = true;
        } else if (bl[0] === ' ') {
          text += '\n' + bl;
          prevIndented = true;
          prevBlank = false;
        } else if (prevIndented) {
          text += '\n' + bl;
          prevIndented = false;
          prevBlank = false;
        } else if (prevBlank || i === 0) {
          text += bl;
          prevIndented = false;
          prevBlank = false;
        } else {
          text += ' ' + bl;
          prevIndented = false;
          prevBlank = false;
        }
      }
    } else {
      text = body.map((b) => b.t).join('\n');
    }
    if (chomping === '') text = text.replace(/\n+$/, '\n');
    else if (chomping === '-') text = text.replace(/\n+$/, '');
    const value = text;

    const headerStart = this.abs(headerSrc, headerCol);
    const headerEnd = this.abs(headerSrc, headerCol + headerLen);
    let rangeEnd = headerEnd;
    let valueRange: { start: number; end: number } | null = null;
    if (body.length > 0) {
      const first = body[0];
      const last = body[body.length - 1];
      const vs = this.abs(first.src, first.col);
      const ve = Math.min(this.lineEnd(last.src) + 1, ctx.text.length);
      valueRange = { start: Math.min(vs, ve), end: Math.max(vs, ve) };
      rangeEnd = ve;
    }
    return {
      kind: 'scalar',
      style: style === '>' ? 'folded' : 'literal',
      value,
      implicit: false,
      range: { start: headerStart, end: rangeEnd },
      valueRange,
      keyRange: null,
      parent: null,
    };
  }

  // ------------------------------------------------------- flow lexers (block)

  private lexInlineMappingValue(value: string, src: number, col: number): Source {
    const first = lineSource(value, this.abs(src, col));
    if (value.includes('}')) return first;
    return this.lexInlineMappingAll(first);
  }

  private lexInlineMappingQuick(first: Source): Source {
    if (first.text.includes('}')) return first;
    return this.lexInlineMappingAll(first);
  }

  private lexInlineMappingAll(first: Source): Source {
    const parts: Source[] = [first];
    while (this.moveToNextLine()) {
      parts.push(this.lineSrc(this.cur, this.cur.t));
    }
    return joinSource(parts);
  }

  private lexInlineSequenceValue(value: string, src: number, col: number): Source {
    const parts: Source[] = [lineSource(value, this.abs(src, col))];
    if (!value.includes(']')) {
      while (this.moveToNextLine()) {
        const lt = this.cur.t.replace(/^[\s]+/, '').replace(/[\s]+$/, '');
        parts.push(lineSource(lt, this.abs(this.cur.src, this.cur.col)));
        if (lt.includes(']')) break;
      }
    }
    return concatSource(parts);
  }

  private lexInlineSequenceAll(first: Source): Source {
    if (first.text.includes(']')) return first;
    const parts: Source[] = [first];
    while (this.moveToNextLine()) {
      const lt = this.cur.t.replace(/^[\s]+/, '').replace(/[\s]+$/, '');
      parts.push(lineSource(lt, this.abs(this.cur.src, this.cur.col)));
      if (lt.includes(']')) break;
    }
    return concatSource(parts);
  }

  /** Порт Parser::parseQuotedString + Inline::parse для document-уровня. */
  private parseQuotedDocument(): FlowValue {
    const q = this.cur.t[0];
    const collected: BlockLine[] = [{ ...this.cur }];
    while (this.moveToNextLine()) {
      collected.push({ ...this.cur });
      if (!this.isEmpty() && this.cur.t[this.cur.t.length - 1] === q) break;
    }
    let text = '';
    const pos: number[] = [];
    let prevNewline = false;
    let prevBackslash = false;
    for (const l of collected) {
      const trimmed = trimPhp(l.t);
      if (trimmed === '') {
        text += '\n';
        pos.push(this.lineEnd(l.src) + 1);
      } else if (!prevNewline && !prevBackslash) {
        text += ' ';
        pos.push(this.abs(l.src, l.col));
      }
      if (trimmed !== '' && l.t[l.t.length - 1] === '\\') {
        const stripped = trimmed.slice(0, -1).replace(/^[\s]+/, '');
        const rawLine = this.ctx.lines[l.src] ?? '';
        const base =
          this.lineStart(l.src) +
          l.col +
          (rawLine.slice(l.col).length - rawLine.slice(l.col).replace(/^ +/, '').length);
        for (let k = 0; k < stripped.length; k++) {
          text += stripped[k];
          pos.push(Math.min(base + k, this.lineEnd(l.src) + 1));
        }
      } else if (trimmed !== '') {
        const rawLine = this.ctx.lines[l.src] ?? '';
        const base =
          this.lineStart(l.src) +
          l.col +
          (rawLine.slice(l.col).length - rawLine.slice(l.col).replace(/^ +/, '').length);
        for (let k = 0; k < trimmed.length; k++) {
          text += trimmed[k];
          pos.push(Math.min(base + k, this.lineEnd(l.src) + 1));
        }
      }
      if (trimmed === '') {
        prevNewline = true;
        prevBackslash = false;
      } else if (l.t[l.t.length - 1] === '\\') {
        prevNewline = false;
        prevBackslash = true;
      } else {
        prevNewline = false;
        prevBackslash = false;
      }
    }
    const srcObj: Source = {
      text,
      abs: (k: number) =>
        k < pos.length ? pos[k] : this.lineEnd(collected[collected.length - 1].src) + 1,
    };
    try {
      return parseInlineValue(srcObj, this.ctx);
    } catch (e) {
      const first = collected[0];
      this.err(inlMsg(e), first.src, first.col, first.col + first.t.length);
      return (e as InlineError).partial ?? implicitNull(this.abs(first.src, first.col));
    }
  }

  /** Порт fallback-ветки doParse: многострочный скаляр документа. */
  private fallbackMultilineString(): FlowValue | null {
    let prevNewline = false;
    let prevBackslash = false;
    let text = '';
    const pos: number[] = [];
    let firstSrc = -1;
    let lastSrc = -1;
    for (const line of this.lines) {
      const rawLine = this.ctx.lines[line.src] ?? '';
      const trimmed = trimPhp(rawLine);
      if (trimmed[0] === '#') continue;
      if (this.isRoot && rawLine[0] === ' ') {
        this.err('Unable to parse.', line.src, 0, rawLine.length);
        return null;
      }
      if (rawLine.includes(': ')) {
        this.err(
          'Mapping values are not allowed in multi-line blocks.',
          line.src,
          0,
          rawLine.length,
        );
        return null;
      }
      if (trimmed === '') {
        text += '\n';
        pos.push(this.lineEnd(line.src) + 1);
      } else if (!prevNewline && !prevBackslash) {
        text += ' ';
        pos.push(this.abs(line.src, line.col));
      }
      const base =
        this.lineStart(line.src) +
        line.col +
        (rawLine.slice(line.col).length - rawLine.slice(line.col).replace(/^ +/, '').length);
      if (trimmed !== '' && rawLine[rawLine.length - 1] === '\\') {
        const stripped = trimmed.slice(0, -1).replace(/^ +/, '');
        for (let k = 0; k < stripped.length; k++) {
          text += stripped[k];
          pos.push(Math.min(base + k, this.lineEnd(line.src) + 1));
        }
      } else if (trimmed !== '') {
        for (let k = 0; k < trimmed.length; k++) {
          text += trimmed[k];
          pos.push(Math.min(base + k, this.lineEnd(line.src) + 1));
        }
      }
      if (firstSrc < 0) firstSrc = line.src;
      lastSrc = line.src;
      if (trimmed === '') {
        prevNewline = true;
        prevBackslash = false;
      } else if (rawLine[rawLine.length - 1] === '\\') {
        prevNewline = false;
        prevBackslash = true;
      } else {
        prevNewline = false;
        prevBackslash = false;
      }
    }
    const srcObj: Source = {
      text,
      abs: (k: number) => (k < pos.length ? pos[k] : this.lineEnd(lastSrc) + 1),
    };
    try {
      const node = parseInlineValue(srcObj, this.ctx);
      if (firstSrc >= 0 && lastSrc >= 0) {
        node.range = {
          start: this.abs(firstSrc, 0),
          end: Math.min(this.lineEnd(lastSrc) + 1, this.ctx.text.length),
        };
      }
      return node;
    } catch {
      return null;
    }
  }
}

function inlMsg(e: unknown): string {
  if (e instanceof InlineError) return e.message;
  return String((e as Error)?.message ?? e);
}

function canonicalDataKey(s: string): string | number {
  if (/^(?:0|-?[1-9][0-9]*)$/.test(s)) {
    const n = Number(s);
    if (String(n) === s) return n;
  }
  return s;
}

function scalarData(node: FlowValue): ScalarValue {
  return node.kind === 'scalar' ? node.value : null;
}

function readerTrim(s: string): string {
  return s !== '' && s.endsWith('\n') ? s.slice(0, -1) : s;
}

function finishBlockSeq(items: { node: FlowValue; dashAbs: number }[]): AstSequenceNode | null {
  if (items.length === 0) return null;
  const nodes = items.map((i) => i.node);
  const node: AstSequenceNode = {
    kind: 'sequence',
    style: 'block',
    items: nodes,
    range: { start: items[0].dashAbs, end: nodes[nodes.length - 1].range.end },
    valueRange: null,
    keyRange: null,
    parent: null,
  };
  for (const n of nodes) n.parent = node;
  return node;
}

function finishBlockMap(entries: AstEntryNode[]): AstMappingNode | null {
  if (entries.length === 0) return null;
  const node: AstMappingNode = {
    kind: 'mapping',
    style: 'block',
    entries,
    range: { start: entries[0].range.start, end: entries[entries.length - 1].range.end },
    valueRange: null,
    keyRange: null,
    parent: null,
  };
  for (const e of entries) e.parent = node;
  return node;
}

/** Пост-обработка значений как CYamlImportReader::trimEmptyLine(). */
function applyReaderTrim(node: import('../../../docs/contracts/ast').AstNode | null): void {
  if (!node) return;
  if (node.kind === 'scalar') {
    if (typeof node.value === 'string') node.value = readerTrim(node.value);
    return;
  }
  if (node.kind === 'sequence') {
    for (const it of node.items) applyReaderTrim(it);
    return;
  }
  if (node.kind === 'mapping') {
    for (const e of node.entries) applyReaderTrim(e.value);
  }
}

export function parseYaml(text: string): YamlParseResult {
  const lineStarts: number[] = [];
  const lines: string[] = [];
  {
    let start = 0;
    let i = 0;
    while (i < text.length) {
      if (text[i] === '\n') {
        let end = i;
        if (end > start && text[end - 1] === '\r') end--;
        lineStarts.push(start);
        lines.push(text.slice(start, end));
        start = i + 1;
        i++;
      } else if (text[i] === '\r') {
        lineStarts.push(start);
        lines.push(text.slice(start, i));
        i++;
        if (i < text.length && text[i] === '\n') i++;
        start = i;
      } else {
        i++;
      }
    }
    lineStarts.push(start);
    lines.push(text.slice(start));
  }

  // cleanup(): правила Symfony построчно
  let dropFrom = 0;
  if (lines.length > 1 && /^%YAML[: ][\d.]+/.test(lines[0])) dropFrom = 1;
  while (dropFrom < lines.length - 1 && lines[dropFrom][0] === '#') dropFrom++;
  if (dropFrom < lines.length && /^---/.test(lines[dropFrom])) {
    dropFrom++;
    let lastContent = lines.length - 1;
    while (lastContent >= dropFrom && trimPhp(lines[lastContent]) === '') lastContent--;
    if (lastContent >= dropFrom && lines[lastContent].endsWith('...')) {
      lines[lastContent] = rtrimPhp(lines[lastContent].slice(0, -3));
      lines.length = lastContent + 1;
      if (lines[lastContent] === '') lines.length = lastContent;
    }
  }

  const blockLines: BlockLine[] = [];
  for (let i = dropFrom; i < lines.length; i++) blockLines.push({ t: lines[i], src: i, col: 0 });

  const ctx: ParseCtx = {
    refs: new Map(),
    refsBeingParsed: [],
    errors: [],
    text,
    lines,
    lineStarts,
    totalLines: lines.length,
  };

  let root: FlowValue | null = null;
  if (blockLines.length > 0) {
    root = new BlockParser(ctx, blockLines, true).parse();
  }
  applyReaderTrim(root);
  const document: AstDocumentNode = {
    kind: 'document',
    range: { start: 0, end: text.length },
    valueRange: null,
    keyRange: null,
    parent: null,
    root: root ?? implicitNull(0),
  };
  if (root) root.parent = document;
  return { document, errors: ctx.errors };
}
