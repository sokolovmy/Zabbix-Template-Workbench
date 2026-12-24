import { describe, expect, it } from 'vitest';
import { suggest } from '../../src/core/complete/suggest';

const data = { macros: [], keys: [], hosts: { 'My tpl': ['agent.ping', 'system.run'] } };

describe('автодополнение выражений триггеров', () => {
  it.each([
    ['last(/', ['/My tpl/']],
    ['last(/My tpl/ag', ['agent.ping']],
    ['{', ['My tpl:']],
    ['{My tpl:sys', ['system.run']],
  ])('%s', (before, options) => {
    expect(suggest(before, 'expression', data)?.options).toEqual(options);
  });
});
