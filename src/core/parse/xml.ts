/**
 * Контракт P2: парсер XML шаблонов Zabbix (docs/contracts/xml.ts).
 *
 * Порт `CXmlImportReader::read()` / `xml_to_array()` (коммит `zabbix.lock`):
 * суффикс повторного тега равен числу ключей родителя на момент вставки,
 * пустой тег – скаляр `''`, атрибуты – дочерние узлы, пробельные текстовые
 * узлы игнорируются (CDATA – нет). Well-formedness обеспечивается тем же
 * разбором; ошибки `xml_to_array` (смешанный контент, текст при атрибутах)
 * копятся в `errors`, дерево достраивается до точки отказа.
 */
import type {
  AstDocumentNode,
  AstEntryNode,
  AstMappingNode,
  AstNode,
  AstParseError,
  AstRange,
  AstScalarNode,
} from '../../../docs/contracts/ast';
import type { XmlParseResult } from '../../../docs/contracts/xml';

const WS = new Set([' ', '\t', '\r', '\n']);

interface XAttr {
  name: string;
  value: string;
  nameRange: AstRange;
  valueRange: AstRange;
}

interface XText {
  kind: 'text';
  value: string;
  range: AstRange;
  whitespace: boolean;
}

interface XCData {
  kind: 'cdata';
  value: string;
  range: AstRange;
}

interface XElem {
  kind: 'elem';
  name: string;
  nameRange: AstRange;
  range: AstRange;
  /** Позиция после `>` открывающего тега. */
  contentStart: number;
  /** Позиция `<` закрывающего тега (для self-closing – позиция `/`). */
  contentEnd: number;
  selfClosing: boolean;
  attrs: XAttr[];
  children: Array<XElem | XText | XCData>;
}

interface NameTok {
  name: string;
  range: AstRange;
}

class XmlParser {
  private pos = 0;
  private readonly errors: AstParseError[] = [];
  private readonly lineStarts: number[] = [0];

  constructor(private readonly text: string) {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') this.lineStarts.push(i + 1);
    }
  }

  private lineAt(offset: number): number {
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  }

  private err(message: string, range: AstRange): void {
    this.errors.push({ message, range, line: this.lineAt(range.start) });
  }

  private at(prefix: string): boolean {
    return this.text.startsWith(prefix, this.pos);
  }

  private skipWs(): void {
    while (this.pos < this.text.length && WS.has(this.text[this.pos])) this.pos++;
  }

  parse(): XmlParseResult {
    if (this.text.startsWith('\uFEFF')) this.pos = 1;
    this.parseProlog();
    let root: XElem | null = null;
    this.skipWs();
    if (this.pos >= this.text.length) {
      this.err(
        this.text.length === 0
          ? 'Cannot read XML: XML is empty.'
          : 'Unexpected end of input, expected start tag',
        { start: this.pos, end: this.pos },
      );
    } else if (this.at('</')) {
      this.err('Unexpected close tag, no start tag', { start: this.pos, end: this.pos + 2 });
    } else if (this.text[this.pos] === '<') {
      root = this.parseElement();
    } else {
      const start = this.pos;
      while (this.pos < this.text.length && this.text[this.pos] !== '<') this.pos++;
      this.err('Unexpected text, expected start tag', { start, end: this.pos });
    }
    if (root) this.parseEpilog();
    return this.toResult(root);
  }

  /** Пролог: объявление XML, комментарии, PI, DOCTYPE и пробелы. */
  private parseProlog(): void {
    for (;;) {
      this.skipWs();
      if (this.pos >= this.text.length) return;
      if (this.at('<?')) {
        this.skipPi();
        continue;
      }
      if (this.at('<!--')) {
        this.skipComment();
        continue;
      }
      if (this.at('<!DOCTYPE')) {
        this.skipDoctype();
        continue;
      }
      if (this.at('<!')) {
        this.err('Unexpected declaration', { start: this.pos, end: this.pos + 2 });
        return;
      }
      return;
    }
  }

  /** Эпилог: после корневого тега допустимы только пробелы, комментарии и PI. */
  private parseEpilog(): void {
    for (;;) {
      this.skipWs();
      if (this.pos >= this.text.length) return;
      if (this.at('<!--')) {
        this.skipComment();
        continue;
      }
      if (this.at('<?')) {
        this.skipPi();
        continue;
      }
      this.err('Extra content at the end of the document', {
        start: this.pos,
        end: Math.min(this.pos + 1, this.text.length),
      });
      return;
    }
  }

  private skipComment(): void {
    const start = this.pos;
    const end = this.text.indexOf('-->', start + 4);
    if (end < 0) {
      this.err('Unclosed comment', { start, end: this.text.length });
      this.pos = this.text.length;
      return;
    }
    this.pos = end + 3;
  }

  private skipPi(): void {
    const start = this.pos;
    const end = this.text.indexOf('?>', start + 2);
    if (end < 0) {
      this.err('Unclosed processing instruction', { start, end: this.text.length });
      this.pos = this.text.length;
      return;
    }
    this.pos = end + 2;
  }

  private skipDoctype(): void {
    let i = this.pos + 9;
    let depth = 0;
    while (i < this.text.length) {
      const c = this.text[i];
      if (c === '"' || c === "'") {
        i++;
        while (i < this.text.length && this.text[i] !== c) i++;
        i++;
        continue;
      }
      if (c === '[') depth++;
      else if (c === ']') depth--;
      else if (c === '>' && depth <= 0) {
        this.pos = i + 1;
        return;
      }
      i++;
    }
    this.err('Unclosed DOCTYPE', { start: this.pos, end: this.text.length });
    this.pos = this.text.length;
  }

  private parseName(): NameTok | null {
    const start = this.pos;
    while (this.pos < this.text.length) {
      const c = this.text[this.pos];
      if (WS.has(c) || c === '>' || c === '/' || c === '=' || c === '<') break;
      this.pos++;
    }
    if (this.pos === start) return null;
    return { name: this.text.slice(start, this.pos), range: { start, end: this.pos } };
  }

  private parseElement(): XElem | null {
    const start = this.pos;
    this.pos++; // '<'
    const nameTok = this.parseName();
    if (!nameTok) {
      this.err('Invalid tag name', { start: this.pos, end: this.pos + 1 });
      while (this.pos < this.text.length && this.text[this.pos] !== '>') this.pos++;
      if (this.text[this.pos] === '>') this.pos++;
      return null;
    }
    const attrs: XAttr[] = [];
    const seen = new Set<string>();
    let selfClosing = false;
    let contentStart = 0;
    let contentEnd = 0;
    let end = 0;
    for (;;) {
      this.skipWs();
      if (this.pos >= this.text.length) {
        this.err('Unexpected end of input in start tag', { start, end: this.text.length });
        return null;
      }
      if (this.text[this.pos] === '>') {
        this.pos++;
        contentStart = this.pos;
        break;
      }
      if (this.at('/>')) {
        contentStart = this.pos;
        contentEnd = this.pos;
        this.pos += 2;
        end = this.pos;
        selfClosing = true;
        break;
      }
      const attrTok = this.parseName();
      if (!attrTok) {
        this.err('Invalid attribute name', { start: this.pos, end: this.pos + 1 });
        this.pos++;
        continue;
      }
      this.skipWs();
      if (this.text[this.pos] !== '=') {
        this.err('Expected "=" after attribute name', {
          start: attrTok.range.end,
          end: attrTok.range.end + 1,
        });
        return null;
      }
      this.pos++;
      this.skipWs();
      const quote = this.text[this.pos];
      if (quote !== '"' && quote !== "'") {
        this.err('Attribute value must be quoted', { start: this.pos, end: this.pos + 1 });
        return null;
      }
      this.pos++;
      const valueStart = this.pos;
      let raw = '';
      while (this.pos < this.text.length && this.text[this.pos] !== quote) {
        raw += this.text[this.pos];
        this.pos++;
      }
      if (this.pos >= this.text.length) {
        this.err('Unterminated attribute value', { start: valueStart, end: this.pos });
        return null;
      }
      this.pos++; // закрывающая кавычка
      const valueRange = { start: valueStart, end: this.pos };
      if (seen.has(attrTok.name)) {
        this.err(`Attribute "${attrTok.name}" is already defined`, attrTok.range);
      }
      seen.add(attrTok.name);
      attrs.push({
        name: attrTok.name,
        value: this.decodeEntities(raw, valueStart),
        nameRange: attrTok.range,
        valueRange,
      });
    }

    const elem: XElem = {
      kind: 'elem',
      name: nameTok.name,
      nameRange: nameTok.range,
      range: { start, end: 0 },
      contentStart,
      contentEnd: selfClosing ? contentEnd : contentStart,
      selfClosing,
      attrs,
      children: [],
    };
    if (selfClosing) {
      elem.range = { start, end };
    } else {
      this.parseContent(elem); // выставляет contentEnd и range.end
    }
    return elem;
  }

  /** Содержимое до закрывающего тега; заполняет children/contentEnd/range.end. */
  private parseContent(elem: XElem): void {
    let textStart = -1;
    let raw = '';
    const flushText = (): void => {
      if (textStart < 0) return;
      const value = this.decodeEntities(raw, textStart);
      elem.children.push({
        kind: 'text',
        value,
        range: { start: textStart, end: this.pos },
        whitespace: isWhitespace(value),
      });
      textStart = -1;
      raw = '';
    };

    while (this.pos < this.text.length) {
      if (this.text[this.pos] !== '<') {
        if (textStart < 0) textStart = this.pos;
        raw += this.text[this.pos];
        this.pos++;
        continue;
      }
      if (this.at('</')) {
        flushText();
        const closeStart = this.pos;
        this.pos += 2;
        const closeTok = this.parseName();
        this.skipWs();
        if (this.text[this.pos] === '>') this.pos++;
        else this.err('Expected ">" in close tag', { start: this.pos, end: this.pos + 1 });
        if (!closeTok || closeTok.name !== elem.name) {
          this.err(
            `Mismatched tag: expected </${elem.name}>`,
            closeTok ? closeTok.range : { start: closeStart, end: this.pos },
          );
        }
        elem.contentEnd = closeStart;
        elem.range.end = this.pos;
        return;
      }
      flushText();
      if (this.at('<!--')) {
        this.skipComment();
        continue;
      }
      if (this.at('<![CDATA[')) {
        const start = this.pos;
        const close = this.text.indexOf(']]>', start + 9);
        if (close < 0) {
          this.err('Unclosed CDATA section', { start, end: this.text.length });
          this.pos = this.text.length;
          return;
        }
        elem.children.push({
          kind: 'cdata',
          value: this.text.slice(start + 9, close),
          range: { start, end: close + 3 },
        });
        this.pos = close + 3;
        continue;
      }
      if (this.at('<?')) {
        this.skipPi();
        continue;
      }
      if (this.at('<!')) {
        this.err('Unexpected declaration in content', { start: this.pos, end: this.pos + 2 });
        this.skipDoctype();
        continue;
      }
      const child = this.parseElement();
      if (child) elem.children.push(child);
      else return;
    }
    flushText();
    this.err('Unexpected end of input, expected close tag', {
      start: this.pos,
      end: this.text.length,
    });
  }

  /** Декодирование сущностей; неизвестные/битые – ошибка, текст остаётся как есть. */
  private decodeEntities(raw: string, base: number): string {
    if (!raw.includes('&')) return raw;
    let out = '';
    let i = 0;
    while (i < raw.length) {
      const c = raw[i];
      if (c !== '&') {
        out += c;
        i++;
        continue;
      }
      const semi = raw.indexOf(';', i + 1);
      if (semi < 0) {
        this.err('Entity reference not closed', { start: base + i, end: base + i + 1 });
        out += c;
        i++;
        continue;
      }
      const body = raw.slice(i + 1, semi);
      let decoded: string | null = null;
      if (body === 'amp') decoded = '&';
      else if (body === 'lt') decoded = '<';
      else if (body === 'gt') decoded = '>';
      else if (body === 'quot') decoded = '"';
      else if (body === 'apos') decoded = "'";
      else if (/^#[0-9]+$/.test(body)) decoded = safeCodePoint(parseInt(body.slice(1), 10));
      else if (/^#[xX][0-9a-fA-F]+$/.test(body))
        decoded = safeCodePoint(parseInt(body.slice(2), 16));
      if (decoded === null) {
        this.err(`Entity "${body}" not defined`, { start: base + i, end: base + semi + 1 });
        out += c;
        i++;
        continue;
      }
      out += decoded;
      i = semi + 1;
    }
    return out;
  }

  // ---- построение AST ----

  private toResult(root: XElem | null): XmlParseResult {
    const document: AstDocumentNode = {
      kind: 'document',
      range: { start: 0, end: this.text.length },
      valueRange: null,
      keyRange: null,
      parent: null,
      root: null as unknown as AstNode,
    };
    if (!root) {
      const scalar = makeScalar('', { start: 0, end: 0 }, null);
      scalar.implicit = true;
      scalar.parent = document;
      document.root = scalar;
      return { document, errors: this.errors };
    }
    const top = makeMapping({ start: root.range.start, end: root.range.end });
    top.parent = document;
    document.root = top;
    const value = this.elementValue(root, `/${root.name}`, top);
    const entry = makeEntry(root.name, root.nameRange, value, root.range, {
      start: root.contentStart,
      end: root.contentEnd,
    });
    entry.parent = top;
    top.entries.push(entry);
    return { document, errors: this.errors };
  }

  /** Значение элемента с учётом атрибутов (ветка `hasAttributes` в PHP). */
  private elementValue(elem: XElem, path: string, parent: AstNode): AstNode {
    if (elem.attrs.length > 0) {
      const map = makeMapping({ start: elem.contentStart, end: elem.contentEnd });
      map.parent = parent;
      for (const attr of elem.attrs) {
        const value = makeScalar(attr.value, attr.valueRange, attr.valueRange);
        const entry = makeEntry(
          attr.name,
          attr.nameRange,
          value,
          { start: attr.nameRange.start, end: attr.valueRange.end },
          attr.valueRange,
        );
        entry.parent = map;
        map.entries.push(entry);
      }
      if (!elem.selfClosing) {
        const content = this.contentValue(elem, path, map);
        if (content.kind === 'mapping') {
          for (const child of content.entries) mergeEntry(map, child);
        } else if (content.kind === 'scalar' && content.value !== '') {
          this.err(
            `Invalid tag "${path}": unexpected text "${trimWs(String(content.value))}"`,
            content.range,
          );
        }
      }
      return map;
    }
    if (elem.selfClosing) {
      const scalar = makeScalar('', { start: elem.contentEnd, end: elem.contentEnd }, null);
      scalar.parent = parent;
      return scalar;
    }
    return this.contentValue(elem, path, parent);
  }

  /** Значение содержимого элемента (дети/текст) – порт тела `xml_to_array`. */
  private contentValue(elem: XElem, path: string, parent: AstNode): AstNode {
    const contentRange = { start: elem.contentStart, end: elem.contentEnd };
    let result: AstNode | null = null;
    for (const child of elem.children) {
      if (child.kind === 'text' || child.kind === 'cdata') {
        if (child.kind === 'text' && child.whitespace) continue;
        if (result === null) {
          const scalar = makeScalar(child.value, child.range, child.range);
          scalar.parent = parent;
          result = scalar;
        } else if (result.kind === 'mapping') {
          this.err(`Invalid tag "${path}": unexpected text "${trimWs(child.value)}"`, child.range);
          break;
        }
        continue;
      }
      if (result === null) {
        const map = makeMapping(contentRange);
        map.parent = parent;
        result = map;
      } else if (result.kind === 'scalar') {
        this.err(
          `Invalid tag "${path}": unexpected text "${trimWs(String(result.value))}"`,
          result.range,
        );
        break;
      }
      const map = result as AstMappingNode;
      let key = child.name;
      if (map.entries.some((e) => String(e.key.value) === key)) {
        key = `${key}${map.entries.length}`;
      }
      const value = this.elementValue(child, `${path}/${child.name}`, map);
      const entry = makeEntry(
        key,
        child.nameRange,
        value,
        { start: child.range.start, end: child.range.end },
        { start: child.contentStart, end: child.contentEnd },
      );
      entry.parent = map;
      map.entries.push(entry);
    }
    if (result === null) {
      const scalar = makeScalar('', contentRange, contentRange);
      scalar.parent = parent;
      return scalar;
    }
    return result;
  }
}

function isWhitespace(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (!WS.has(s[i])) return false;
  return true;
}

function trimWs(s: string): string {
  return s.replace(/^\s+/, '').replace(/\s+$/, '');
}

function safeCodePoint(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  return String.fromCodePoint(code);
}

function makeScalar(value: string, range: AstRange, valueRange: AstRange | null): AstScalarNode {
  return {
    kind: 'scalar',
    style: 'plain',
    value,
    implicit: false,
    range,
    valueRange,
    keyRange: null,
    parent: null,
  };
}

function makeMapping(range: AstRange): AstMappingNode {
  return {
    kind: 'mapping',
    style: 'block',
    entries: [],
    range,
    valueRange: null,
    keyRange: null,
    parent: null,
  };
}

function makeEntry(
  keyName: string,
  keyRange: AstRange,
  value: AstNode,
  range: AstRange,
  valueRange: AstRange,
): AstEntryNode {
  const key = makeScalar(keyName, keyRange, keyRange);
  const node: AstEntryNode = {
    kind: 'entry',
    style: 'block',
    key,
    value,
    range,
    valueRange,
    keyRange: key.range,
    parent: null,
  };
  key.parent = node;
  value.parent = node;
  return node;
}

/** Вставка дочернего узла в map атрибутов с коллизией имён (порт PHP). */
function mergeEntry(map: AstMappingNode, child: AstEntryNode): void {
  let key = String(child.key.value);
  if (map.entries.some((e) => String(e.key.value) === key)) {
    key = `${key}${map.entries.length}`;
  }
  const existing = map.entries.find((e) => String(e.key.value) === key);
  if (existing) {
    existing.value = child.value;
    child.value.parent = existing;
    child.parent = null;
    return;
  }
  child.key = makeScalar(key, child.key.range, child.key.valueRange);
  child.key.parent = child;
  child.parent = map;
  map.entries.push(child);
}

export function parseXml(text: string): XmlParseResult {
  return new XmlParser(text).parse();
}
