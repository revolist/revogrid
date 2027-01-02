import {
  LogicFunction,
  LogicFunctionExtraParam,
  LogicFunctionParam,
} from '../../filter.types';

const lsEq: LogicFunction = function (
  value: LogicFunctionParam,
  extra?: LogicFunctionExtraParam,
) {
  if (typeof value === 'number' && extra !== undefined && extra !== null) {
    const conditionValue = parseFloat(extra.toString());
    return value <= conditionValue;
  }
  return false;
};

lsEq.extra = 'input';
export default lsEq;
