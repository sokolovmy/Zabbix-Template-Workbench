/**
 * Порт хуков C50ImportValidator: `transformZero2Array` (preprocessor) и
 * `validateHttpPosts` (ex_validate `posts` у шагов HTTP-тестов).
 */
import type {
  HookApi,
  Rule,
  ValueMapNode,
  ValueNode,
} from '../../../../docs/contracts/diagnostics';
import { XML } from '../../../../docs/contracts/diagnostics';
import { emptyArrayNode } from './php';

/**
 * `transformZero2Array($value)`: строковый `'0'` (пустой XML-тег) становится
 * пустым массивом; остальное – без изменений. `===` – как в PHP, int 0 не трогается.
 */
export function transformZero2Array(
  value: ValueNode,
  _parent: ValueMapNode | null,
  _path: string,
  _api: HookApi,
): ValueNode {
  return value.kind === 'scalar' && value.value === '0' ? emptyArrayNode(value.range) : value;
}

/**
 * `validateHttpPosts($data, ?array $parent_data, $path)`: пары post_field
 * (массив из XML/YAML) или единая строка `a=b&c=d`.
 */
export function validateHttpPosts(
  value: ValueNode,
  _parent: ValueMapNode | null,
  path: string,
  api: HookApi,
): ValueNode {
  const isArray = value.kind !== 'scalar';
  const rules: Rule = isArray
    ? {
        type: XML.INDEXED_ARRAY,
        prefix: 'post_field',
        rules: {
          post_field: {
            type: XML.ARRAY,
            rules: {
              name: { type: XML.STRING | XML.REQUIRED },
              value: { type: XML.STRING | XML.REQUIRED },
            },
          },
        },
      }
    : { type: XML.STRING, default: '' };
  api.validate(rules, value, path);
  return value;
}
