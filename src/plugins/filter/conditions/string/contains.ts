import { getFilterValue } from '../value';
import { getFilterLocale } from '../locale';
import { LogicFunction, LogicFunctionExtraParam, LogicFunctionParam } from '../../filter.types';

const contains: LogicFunction = (value: LogicFunctionParam, extra?: LogicFunctionExtraParam) => {
  if (!extra) {
    return true;
  }
  if (value === null || value === undefined || value === '') {
    return false;
  }
  if (extra) {
    const text = getFilterValue(value);
    const locale = getFilterLocale();
    return text !== undefined && text.toLocaleLowerCase(locale).includes(extra.toString().toLocaleLowerCase(locale));
  }
  return true;
};

export const notContains: LogicFunction = (value: LogicFunctionParam, extra?: LogicFunctionExtraParam) => {
  return !contains(value, extra);
};
notContains.extra = 'input';
contains.extra = 'input';
export default contains;
