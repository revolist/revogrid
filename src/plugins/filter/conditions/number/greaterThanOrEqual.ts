import {
  LogicFunction,
  LogicFunctionExtraParam,
  LogicFunctionParam,
} from '../../filter.types';

const gtThanEq: LogicFunction = function (
  value: LogicFunctionParam,
  extra?: LogicFunctionExtraParam,
) {
  if (typeof value === 'number' && extra !== undefined && extra !== null) {
    const conditionValue = parseFloat(extra.toString());
    return value >= conditionValue;
  }
  return false;
};

gtThanEq.extra = 'input';
export default gtThanEq;
