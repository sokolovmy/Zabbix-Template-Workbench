/**
 * Порт хуков `error_handler` C52ImportValidator (карточка V3):
 * `validatePreprocErrHandler` (ex_validate) и `defaultPreprocErrHandler`
 * (ex_default – зовёт только конвертер, движок его не вызывает).
 */
import type {
  HookApi,
  ValueMapNode,
  ValueNode,
  ValueScalar,
} from '../../../../docs/contracts/diagnostics';
import { XML } from '../../../../docs/contracts/diagnostics';
import { PREPROC_NAME, PREPROC_VALUE } from './constants';
import { eq, scalarAt } from './php';

/** `ITEM_PREPROCESSING_ERROR_HANDLER` (C52): «число → имя». */
const ERROR_HANDLER: Record<string, string> = {
  '0': PREPROC_NAME.ORIGINAL_ERROR,
  '1': PREPROC_NAME.DISCARD_VALUE,
  '2': PREPROC_NAME.CUSTOM_VALUE,
  '3': PREPROC_NAME.CUSTOM_ERROR,
};

/**
 * `validatePreprocErrHandler@02499152` – ex_validate `error_handler`: для шага
 * типа CHECK_NOT_SUPPORTED значение ORIGINAL_ERROR запрещено (`unset($in[…])`).
 */
export function validatePreprocErrHandler(
  value: ValueNode,
  parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  const inMap: Record<string, string> = { ...ERROR_HANDLER };
  if (parent !== null && eq(scalarAt(parent, 'type'), PREPROC_NAME.CHECK_NOT_SUPPORTED)) {
    delete inMap['0'];
  }
  api.validate({ type: XML.STRING, in: inMap }, value, path);
  return value;
}

/**
 * `defaultPreprocErrHandler@d04df5ec` – ex_default `error_handler`: дефолт по
 * типу шага. Сравнение с числом 26 (данные после конвертации констант – так
 * их видит `CDefaultImportConverter`); движок хук не зовёт (ex_default – поле
 * конвертера, см. DECISIONS V1), регистрация – для гейта сборки и стадии R.
 */
export function defaultPreprocErrHandler(data: ValueMapNode): ValueScalar {
  if (eq(scalarAt(data, 'type'), PREPROC_VALUE.CHECK_NOT_SUPPORTED)) {
    return PREPROC_VALUE.DISCARD_VALUE;
  }
  return PREPROC_VALUE.ORIGINAL_ERROR;
}
