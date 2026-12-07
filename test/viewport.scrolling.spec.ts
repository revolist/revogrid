import GridScrollingService from '../src/components/revoGrid/viewport.scrolling.service';
import type { ViewPortScrollEvent } from '../src/types';

describe('viewport scroll synchronization', () => {
  it('starts all pane writes together and waits for every pane before publishing', async () => {
    const event: ViewPortScrollEvent = { dimension: 'rgRow', coordinate: 30 };
    const publish = jest.fn();
    const service = new GridScrollingService(publish);
    let finishFirst!: () => void;
    const first = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finishFirst = resolve;
        }),
    );
    let finishSecond!: () => void;
    const second = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finishSecond = resolve;
        }),
    );
    service.registerElements({
      rgCol: [{ setScroll: first }, { setScroll: second }],
    });

    const scrolling = service.proxyScroll(event);
    expect(first).toHaveBeenCalledWith(event);
    expect(second).toHaveBeenCalledWith(event);
    expect(publish).not.toHaveBeenCalled();
    finishFirst();
    await Promise.resolve();
    expect(publish).not.toHaveBeenCalled();
    finishSecond();
    await scrolling;
    expect(second).toHaveBeenCalledWith(event);
    expect(publish).toHaveBeenCalledWith(event);
  });

  it('does not publish an older scroll after a newer request finishes first', async () => {
    const publish = jest.fn();
    const service = new GridScrollingService(publish);
    const pending = new Map<number, () => void>();
    service.registerElements({
      rgCol: [
        {
          setScroll: (event) =>
            new Promise<void>((resolve) => {
              pending.set(event.coordinate, resolve);
            }),
        },
      ],
    });

    const older = service.proxyScroll({
      dimension: 'rgCol',
      coordinate: 57_882,
    });
    const newer = service.proxyScroll({ dimension: 'rgCol', coordinate: 0 });
    pending.get(0)!();
    await newer;
    pending.get(57_882)!();
    await older;
    expect(publish.mock.calls).toEqual([
      [{ dimension: 'rgCol', coordinate: 0 }],
    ]);
  });

  it('keeps simultaneous row and column requests independent', async () => {
    const publish = jest.fn();
    const service = new GridScrollingService(publish);
    service.registerElements({ rgCol: [{ setScroll: async () => undefined }] });
    const row = { dimension: 'rgRow' as const, coordinate: 500 };
    const column = { dimension: 'rgCol' as const, coordinate: 250 };
    await Promise.all([service.proxyScroll(row), service.proxyScroll(column)]);
    expect(publish).toHaveBeenCalledWith(row);
    expect(publish).toHaveBeenCalledWith(column);
  });

  it('transfers pinned deltas and publishes the last adjusted event', async () => {
    const event: ViewPortScrollEvent = {
      dimension: 'rgCol',
      coordinate: 10,
      delta: 5,
    };
    const adjusted = { ...event, coordinate: 15 };
    const publish = jest.fn();
    const service = new GridScrollingService(publish);
    const origin = jest.fn(() => Promise.resolve(event));
    const header = jest.fn(() => Promise.resolve(event));
    const change = jest.fn(() => Promise.resolve(adjusted));
    service.registerElements({
      headerRow: [{ changeScroll: header }],
      colPinStart: [{ changeScroll: origin }],
      rgCol: [{ changeScroll: change }],
      colScroll: [{}],
    });

    await service.proxyScroll(event, 'colPinStart');
    expect(header).not.toHaveBeenCalled();
    expect(origin).not.toHaveBeenCalled();
    expect(change).toHaveBeenCalledWith(event);
    expect(publish).toHaveBeenCalledWith(adjusted);

    change.mockClear();
    await service.proxyScroll({ ...event, delta: 0 }, 'colPinStart');
    expect(change).not.toHaveBeenCalled();
  });

  it('keeps independent pinned scrolling in its own dimension', async () => {
    const event: ViewPortScrollEvent = {
      dimension: 'rgCol',
      coordinate: 10,
      delta: 5,
    };
    const publish = jest.fn();
    const service = new GridScrollingService(publish);
    const change = jest.fn(() => Promise.resolve(event));
    service.registerElements({ rgCol: [{ changeScroll: change }] });

    await service.proxyScroll(event, 'colPinEnd', true);
    expect(change).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith({ ...event, dimension: 'colPinEnd' });
  });

  it('keeps pinned native feedback from superseding a main viewport request', async () => {
    const publish = jest.fn();
    const service = new GridScrollingService(publish);
    let finish!: () => void;
    service.registerElements({
      rgCol: [
        {
          setScroll: () =>
            new Promise<void>((resolve) => {
              finish = resolve;
            }),
        },
      ],
    });
    const navigation = { dimension: 'rgCol' as const, coordinate: 300 };
    const pending = service.proxyScroll(navigation);
    await service.proxyScroll(
      { dimension: 'rgCol', coordinate: 20 },
      'colPinStart',
    );
    finish();
    await pending;
    expect(publish.mock.calls).toEqual([
      [{ dimension: 'colPinStart', coordinate: 20 }],
      [navigation],
    ]);
  });
});
