import type { EvaluateVisible, FormValue, VisibleCondition } from '../../../docs/contracts/view';

function scalar(value: FormValue | undefined): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return typeof value === 'string' ? value : String(value);
}

export const evaluateVisible: EvaluateVisible = (condition, values) => {
  if (condition === undefined) {
    return true;
  }
  if ('all' in condition) {
    return condition.all.every((c) => evaluateVisible(c, values));
  }
  if ('any' in condition) {
    return condition.any.some((c) => evaluateVisible(c, values));
  }
  if ('not' in condition) {
    return !evaluateVisible(condition.not, values);
  }
  const value = scalar(values[condition.field]);
  if ('exists' in condition) {
    return (values[condition.field] !== undefined) === condition.exists;
  }
  if ('in' in condition) {
    return value !== null && condition.in.includes(value);
  }
  if ('notIn' in condition) {
    return !(value !== null && condition.notIn.includes(value));
  }
  if ('eq' in condition) {
    return value === condition.eq;
  }
  return value !== condition.ne;
};
