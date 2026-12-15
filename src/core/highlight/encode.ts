/**
 * H1: кодирование токенов подсветки в delta-формат `SemanticTokens`
 * (VS Code). Чистая функция без vscode API: строка/символ вычисляются по
 * lineStarts текста, многострочные токены режутся на сегменты строк
 * (semantic-токены однострочные), дельты – как в LSP:
 * [deltaLine, deltaStartChar, length, tokenType, tokenModifiers].
 */
import type { HighlightToken, HighlightTokenType } from '../../../docs/contracts/highlight';
import { computeLineStarts, lineIndexOf } from './valueMap';

export interface EncodedSegment {
  line: number;
  char: number;
  length: number;
  type: number;
}

/** Длина текста строки без перевода строки. */
function lineTextLength(text: string, lineStarts: number[], line: number): number {
  const start = lineStarts[line];
  let end = start;
  while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++;
  return end - start;
}

/** Длина перевода строки после позиции (LF=1, CRLF=2, CR=1, конец текста=0). */
function lineBreakLength(text: string, at: number): number {
  if (at >= text.length) return 0;
  if (text[at] === '\n') return 1;
  if (text[at] === '\r') return text[at + 1] === '\n' ? 2 : 1;
  return 0;
}

/**
 * Токены → сегменты строк, отсортированные по (line, char). Токены должны
 * быть отсортированы по start и не пересекаться (контракт H1); сегменты
 * нулевой длины отбрасываются.
 */
export function encodeSegments(
  text: string,
  tokens: HighlightToken[],
  tokenTypes: readonly HighlightTokenType[],
): EncodedSegment[] {
  const lineStarts = computeLineStarts(text);
  const typeIndex = new Map<string, number>();
  tokenTypes.forEach((t, i) => typeIndex.set(t, i));

  const segments: EncodedSegment[] = [];
  for (const tok of tokens) {
    const type = typeIndex.get(tok.type);
    if (type === undefined || tok.end <= tok.start) continue;
    let pos = tok.start;
    while (pos < tok.end) {
      const line = lineIndexOf(lineStarts, pos);
      const lineEnd = lineStarts[line] + lineTextLength(text, lineStarts, line);
      const segEnd = Math.min(tok.end, lineEnd);
      const length = segEnd - pos;
      if (length > 0) {
        segments.push({ line, char: pos - lineStarts[line], length, type });
      }
      if (segEnd >= tok.end) break;
      pos = lineEnd + lineBreakLength(text, lineEnd);
    }
  }
  segments.sort((a, b) => a.line - b.line || a.char - b.char);
  return segments;
}

/** Сегменты → delta-массив `SemanticTokens.data`. */
export function encodeSemanticTokens(
  text: string,
  tokens: HighlightToken[],
  tokenTypes: readonly HighlightTokenType[],
): Uint32Array {
  const segments = encodeSegments(text, tokens, tokenTypes);
  const data: number[] = [];
  let prevLine = 0;
  let prevChar = 0;
  for (const s of segments) {
    const deltaLine = s.line - prevLine;
    const deltaChar = deltaLine === 0 ? s.char - prevChar : s.char;
    data.push(deltaLine, deltaChar, s.length, s.type, 0);
    prevLine = s.line;
    prevChar = s.char;
  }
  return new Uint32Array(data);
}
