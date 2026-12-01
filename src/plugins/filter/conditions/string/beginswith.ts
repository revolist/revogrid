import { getFilterValue } from '../value';
import { getFilterLocale } from '../locale';
import { LogicFunction, LogicFunctionExtraParam, LogicFunctionParam } from '../../filter.types';

const beginsWith: LogicFunction = (value: LogicFunctionParam, extra?: LogicFunctionExtraParam) => {
  if (value === null || value === undefined || value === '') {
    return false;
  }
  if (!extra) {
    return true;
  }
  const text = getFilterValue(value);
  const filterText = getFilterValue(extra);
  const locale = getFilterLocale();
  return text !== undefined && filterText !== undefined &&
    text.toLocaleLowerCase(locale).startsWith(filterText.toLocaleLowerCase(locale));
};

beginsWith.extra = 'input';
export default beginsWith;
