import { SelectionStoreConnector } from '../src/services/selection.store.connector';
import { calculateDimensionData } from '../src/store/dimension/dimension.helpers';
import { getFirstItem, getLastItem } from '../src/store/vp/viewport.helpers';
import { ViewportStore } from '../src/store/vp/viewport.store';
import { columnTypes, rowTypes } from '../src/store';

describe('steady-state interaction at large dimensions', () => {
  it.each([
    ['rgRow', 1_000],
    ['rgRow', 10_000],
    ['rgRow', 100_000],
    ['rgRow', 1_000_000],
    ['rgCol', 1_000],
    ['rgCol', 10_000],
  ] as const)(
    '%s renders a bounded window with %d logical items',
    (type, count) => {
      const viewport = new ViewportStore(type);
      viewport.setViewport({
        clientSize: 300,
        virtualSize: 300,
        realCount: count,
      });
      const originItemSize = 30;
      const midpoint = count / 2;
      const overrides = { 10: 60, [midpoint]: 60 };
      const customSizeRead = jest.fn();
      const sizes = new Proxy(overrides, {
        get(target, property, receiver) {
          customSizeRead();
          return Reflect.get(target, property, receiver);
        },
      });
      const dimension = {
        ...calculateDimensionData(originItemSize, overrides),
        originItemSize,
        sizes,
        realSize: count * originItemSize + 60,
      };
      const notify = jest.fn();
      const unsubscribe = viewport.store.onChange('items', notify);
      try {
        const scroll = (coordinate: number) => {
          viewport.setViewPortCoordinate(coordinate, dimension);
        };
        scroll(0);
        const middleCoordinate = midpoint * originItemSize + 30;
        scroll(middleCoordinate);
        const window = viewport.getItems();
        expect(window.items.length).toBeLessThanOrEqual(16);
        expect(getFirstItem(window).itemIndex).toBeLessThanOrEqual(midpoint);
        expect(getLastItem(window).end).toBeGreaterThan(middleCoordinate + 300);
        scroll(middleCoordinate);
        expect(viewport.getItems().items).toBe(window.items);

        scroll(middleCoordinate + 30);
        scroll(dimension.realSize - 300);
        expect(getLastItem(viewport.getItems()).itemIndex).toBe(count - 1);
        expect(customSizeRead.mock.calls.length).toBeLessThanOrEqual(100);
        expect(notify.mock.calls.length).toBeLessThanOrEqual(4);
      } finally {
        unsubscribe();
        viewport.store.dispose();
      }
    },
  );

  it.each([1_000, 10_000, 100_000, 1_000_000])(
    'publishes one select-all rectangle per populated pane with %d data rows',
    (count) => {
      const connector = new SelectionStoreConnector();
      columnTypes.forEach((type, x) => connector.registerColumn(x, type));
      rowTypes.forEach((type, y) => connector.registerRow(y, type));
      const panes = rowTypes.flatMap((rowType, y) =>
        columnTypes.map((columnType, x) => {
          const pane = connector.register({ x, y });
          const rows = rowType === 'rgRow' ? count : 2;
          const columns = columnType === 'rgCol' ? 10_000 : 3;
          pane.setLastCell({ x: columns, y: rows });
          const rangeChanged = jest.fn();
          pane.onChange('range', rangeChanged);
          return { pane, rangeChanged, rows, columns };
        }),
      );
      try {
        connector.selectAll();
        for (const { pane, rangeChanged, rows, columns } of panes) {
          const range = { x: 0, y: 0, x1: columns - 1, y1: rows - 1 };
          expect(rangeChanged).toHaveBeenCalledTimes(1);
          expect(rangeChanged).toHaveBeenCalledWith(range);
          expect(pane.store.get('range')).toEqual(range);
        }
      } finally {
        panes.forEach(({ pane }) => pane.dispose());
      }
    },
  );
});
