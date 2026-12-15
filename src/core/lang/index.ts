/**
 * S1: языки внутри полей – публичный API `core/lang`.
 *
 * Контракт – `docs/contracts/lang.ts`; реализации – порты PHP-парсеров
 * Zabbix (коммит `zabbix.lock`). Модуль не зависит от vscode API.
 */
export type {
  ExpressionOptions,
  ExpressionParseResult,
  ExprToken,
  ExprTokenData,
  ExprTokenKind,
  FilterInfo,
  FilterToken,
  FuncParam,
  HistParam,
  HistParamType,
  ItemKeyOptions,
  ItemKeyParam,
  ItemKeyParamType,
  ItemKeyParseResult,
  LangError,
  LangErrorCode,
  LangRange,
  LegacyExpressionOptions,
  LegacyExpressionParseResult,
  LegacyFunctionData,
  LegacyFunctionMacroData,
  LegacyToken,
  LegacyTokenData,
  LegacyTokenKind,
  MacroFunction,
  MacroKind,
  MacroResult,
  MathParam,
  PeriodInfo,
  QueryInfo,
  UserMacroOptions,
} from '../../../docs/contracts/lang';

export { parseItemKey } from './itemKey';
export { parseExpression } from './expression';
export { parseLegacyExpression } from './legacy';
export {
  parseUserMacro,
  parseLldMacro,
  parseUserMacroFunction,
  parseLldMacroFunction,
  scanMacros,
} from './macro';
