import ColumnService from '../src/components/data/column.service';
import { AutoFillService } from '../src/components/overlay/autofill.service';
import { DataStore } from '../src/store/dataSource/data.store';
import { DimensionStore } from '../src/store/dimension/dimension.store';

describe('AutoFillService pointer release', () => {
  it('uses the final pointer position even when released before the debounce expires', () => {
    jest.useFakeTimers();
    try {
      const el = document.createElement('div');
      jest.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 90,
        height: 90,
      } as DOMRect);
      const dimensionRow = new DimensionStore('rgRow').store;
      const dimensionCol = new DimensionStore('rgCol').store;
      dimensionRow.set('originItemSize', 30);
      dimensionCol.set('originItemSize', 30);
      const focus = { x: 0, y: 0 };
      const range = { ...focus, x1: 0, y1: 0 };
      const data = {
        el,
        rows: dimensionRow.state,
        cols: dimensionCol.state,
        lastCell: { x: 3, y: 3 },
        focus,
        range,
        edit: null,
      };
      const dataStore = new DataStore('rgRow').store;
      const columns = new DataStore('rgCol').store;
      const setRange = jest.fn(() => true);
      const setTempRange = jest.fn(() => null);
      const service = new AutoFillService({
        dataStore,
        dimensionRow,
        dimensionCol,
        columnService: new ColumnService(dataStore, columns),
        getData: () => data,
        setRange,
        setTempRange,
        selectionChanged: () => new Event('selection'),
        rangeCopy: () => new Event('copy'),
        rangeDataApply: () => new CustomEvent('apply'),
        clearRangeDataApply: (detail) => new CustomEvent('clear', { detail }),
      });

      service.selectionStart(el, data);
      service.selectionMouseMove(
        new MouseEvent('mousemove', { clientX: 45, clientY: 45 }),
      );
      expect(setTempRange).not.toHaveBeenCalled();

      service.clearAutoFillSelection(focus, range);
      jest.runOnlyPendingTimers();

      expect(setRange).toHaveBeenCalledTimes(1);
      expect(setRange).toHaveBeenCalledWith({ x: 0, y: 0, x1: 1, y1: 1 });
    } finally {
      jest.useRealTimers();
    }
  });
});
