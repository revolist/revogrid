import { getFilterValue } from '../value';
import {
  LogicFunction,
  LogicFunctionExtraParam,
  LogicFunctionParam,
} from '../../filter.types';

const contains: LogicFunction = (
  value: LogicFunctionParam,
  extra?: LogicFunctionExtraParam,
) => {
  if (!extra) {
    return true;
  }
  if (value === null || value === undefined || value === '') {
    return false;
  }
  if (extra) {
    const text = getFilterValue(value);
    return (
      text !== undefined &&
      text.toLocaleLowerCase().indexOf(extra.toString().toLocaleLowerCase()) >
        -1
    );
  }
  return true;
};

export const notContains: LogicFunction = (
  value: LogicFunctionParam,
  extra?: LogicFunctionExtraParam,
) => {
  return !contains(value, extra);
};
notContains.extra = 'input';
contains.extra = 'input';
export default contains;
