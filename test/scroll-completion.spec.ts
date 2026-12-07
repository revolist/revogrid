import LocalScrollService, {
  getResizeScrollFeedback,
} from '../src/services/local.scroll.service';
import GridScrollingService from '../src/components/revoGrid/viewport.scrolling.service';
import ViewportService from '../src/components/revoGrid/viewport.service';
import { RevoGridComponent } from '../src/components/revoGrid/revo-grid';
import { RevogrViewportScroll } from '../src/components/scroll/revogr-viewport-scroll';
import { RevogrScrollVirtual } from '../src/components/scrollable/revogr-scroll-virtual';
import { LocalScrollTimer } from '../src/services/local.scroll.timer';
import type { ViewPortScrollEvent } from '../src/types';

describe('scroll completion during pane changes', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;

  async function flushFrame() {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((callback) => callback(0));
    await Promise.resolve();
  }

  beforeEach(() => {
    frames.clear();
    nextFrame = 0;
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        frames.set(++nextFrame, callback);
        return nextFrame;
      });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames.delete(id);
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([false, true])(
    'keeps a requested reset when column resizing feeds back an old position (forced: %s)',
    async (force) => {
      const publish = jest.fn();
      const applied: number[] = [];
      const service = new LocalScrollService({
        runScroll: publish,
        applyScroll: (event) => {
          applied.push(event.coordinate);
          return event.coordinate;
        },
      });
      service.setParams({ contentSize: 60_000, clientSize: 1_878 }, 'rgCol');
      const initial = service.setScroll({
        dimension: 'rgCol',
        coordinate: 58_122,
      });
      await flushFrame();
      await initial;

      const reset = service.setScroll({ dimension: 'rgCol', coordinate: 0 });
      service.setParams({ contentSize: 59_760, clientSize: 1_878 }, 'rgCol');
      // Repartitioning columns can clamp the physical scrollbar before the
      // frame applying the newer explicit request. Resize uses the same path.
      service.scroll(57_882, 'rgCol', force);
      await flushFrame();
      await reset;
      expect(applied).toEqual([58_122, 0]);
      expect(publish).not.toHaveBeenCalled();

      // Once the requested write completes, new native input is accepted.
      service.scroll(120, 'rgCol');
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ coordinate: 120 }),
      );
    },
  );

  it('lets a newer explicit request replace an unapplied scroll', async () => {
    const apply = jest.fn((event: ViewPortScrollEvent) => event.coordinate);
    const service = new LocalScrollService({
      runScroll: jest.fn(),
      applyScroll: apply,
    });
    service.setParams({ contentSize: 60_000, clientSize: 1_878 }, 'rgCol');
    const first = service.setScroll({ dimension: 'rgCol', coordinate: 0 });
    const last = service.setScroll({ dimension: 'rgCol', coordinate: 30_000 });
    await flushFrame();
    await Promise.all([first, last]);
    expect(apply.mock.calls.map(([event]) => event.coordinate)).toEqual([
      30_000,
    ]);
  });

  it('distinguishes a clamp after a completed scroll from new native input', async () => {
    const publish = jest.fn();
    let limit = 500;
    const service = new LocalScrollService({
      runScroll: publish,
      readScrollLimit: () => limit,
      applyScroll: (event) => event.coordinate,
    });
    service.setParams(
      { contentSize: 600, clientSize: 100, virtualSize: 0 },
      'rgRow',
    );
    const scroll = service.setScroll({ dimension: 'rgRow', coordinate: 500 });
    await flushFrame();
    await scroll;

    limit = 400;
    service.scroll(400, 'rgRow');
    service.scroll(350, 'rgRow');

    expect(
      publish.mock.calls.map(([event]) => [
        event.coordinate,
        getResizeScrollFeedback(event),
      ]),
    ).toEqual([
      [400, 'resize'],
      [350, undefined],
    ]);
  });

  it('skips an obsolete write even after its frame callback has run', async () => {
    const apply = jest.fn();
    const service = new LocalScrollService({
      runScroll: jest.fn(),
      applyScroll: apply,
    });
    const first = service.setScroll({ dimension: 'rgCol', coordinate: 100 });
    const oldFrame = flushFrame();
    const second = service.setScroll({ dimension: 'rgCol', coordinate: 200 });
    await oldFrame;
    expect(apply).not.toHaveBeenCalled();
    await flushFrame();
    await Promise.all([first, second]);
    expect(apply.mock.calls).toEqual([
      [{ dimension: 'rgCol', coordinate: 200 }],
    ]);
  });

  it('lets native input replace a pending write when geometry is unchanged', async () => {
    const publish = jest.fn();
    const apply = jest.fn((event: ViewPortScrollEvent) => event.coordinate);
    const service = new LocalScrollService({
      runScroll: publish,
      applyScroll: apply,
    });
    service.setParams({ contentSize: 60_000, clientSize: 1_878 }, 'rgCol');
    const initial = service.setScroll({ dimension: 'rgCol', coordinate: 100 });
    await flushFrame();
    await initial;
    apply.mockClear();
    const pending = service.setScroll({ dimension: 'rgCol', coordinate: 0 });
    service.scroll(120, 'rgCol');
    await flushFrame();
    await pending;
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ coordinate: 120 }),
    );
    expect(apply).not.toHaveBeenCalled();
  });

  it('lets native input replace the first pending write at stable geometry', async () => {
    const publish = jest.fn();
    const apply = jest.fn();
    const service = new LocalScrollService({
      runScroll: publish,
      applyScroll: apply,
    });
    service.setParams({ contentSize: 1_000, clientSize: 200 }, 'rgCol');
    const pending = service.setScroll({ dimension: 'rgCol', coordinate: 0 });
    service.scroll(120, 'rgCol');
    await flushFrame();
    await pending;
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ coordinate: 120 }),
    );
    expect(apply).not.toHaveBeenCalled();
  });

  it.each(['viewport', 'scrollbar'] as const)(
    'lets native %s input inside the throttle window replace a pending write',
    async (kind) => {
      jest
        .useFakeTimers({
          doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'],
        })
        .setSystemTime(1_000);
      try {
        const element = document.createElement('div');
        const viewport = new RevogrViewportScroll();
        const scrollbar = new RevogrScrollVirtual();
        const component = kind === 'viewport' ? viewport : scrollbar;
        const publish = jest.fn();
        const timer = new LocalScrollTimer(10);
        const service = new LocalScrollService({
          runScroll: publish,
          applyScroll: (event) => {
            element.scrollLeft = event.coordinate;
            timer.setCoordinate(event);
            return element.scrollLeft;
          },
        });
        service.setParams({ contentSize: 1_000, clientSize: 200 }, 'rgCol');
        const initial = service.setScroll({
          dimension: 'rgCol',
          coordinate: 100,
        });
        await flushFrame();
        await initial;
        Object.defineProperty(viewport, 'horizontalScroll', { value: element });
        Object.assign(component, {
          dimension: 'rgCol',
          localScrollTimer: timer,
          localScrollService: service,
        });

        const pending = component.setScroll({
          dimension: 'rgCol',
          coordinate: 0,
        });
        jest.setSystemTime(1_001);
        element.scrollLeft = 120;
        const event = { target: element } as unknown as MouseEvent;
        if (kind === 'viewport') await viewport.applyScroll('rgCol', event);
        else scrollbar.onScroll(event);
        await flushFrame();
        await pending;
        jest.advanceTimersByTime(60);

        expect(element.scrollLeft).toBe(120);
        expect(publish).toHaveBeenCalledTimes(1);
        expect(publish).toHaveBeenCalledWith(
          expect.objectContaining({ coordinate: 120 }),
        );
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it.each(['rgRow', 'rgCol'] as const)(
    'keeps pending %s navigation when delayed resize reconciliation sees unchanged geometry',
    async (dimension) => {
      const publish = jest.fn();
      const apply = jest.fn((event: ViewPortScrollEvent) => event.coordinate);
      const service = new LocalScrollService({
        runScroll: publish,
        applyScroll: apply,
      });
      service.setParams({ contentSize: 59_760, clientSize: 1_638 }, dimension);
      const initial = service.setScroll({ dimension, coordinate: 0 });
      await flushFrame();
      await initial;
      apply.mockClear();

      const requested = service.setScroll({ dimension, coordinate: 29_880 });
      // The pane's throttled resize callback can arrive after a new public
      // navigation starts, even though its dimensions already match the DOM.
      service.scroll(0, dimension, true);
      await flushFrame();
      await requested;
      expect(apply).toHaveBeenCalledWith({ dimension, coordinate: 29_880 });
      expect(publish).not.toHaveBeenCalled();

      // Resize still reconciles an idle pane, including an unchanged position.
      service.scroll(29_880, dimension, true);
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ dimension, coordinate: 29_880 }),
      );
    },
  );

  it('does not replay a throttled native coordinate after a newer physical write', async () => {
    jest.useFakeTimers().setSystemTime(1_000);
    try {
      const viewport = new RevogrViewportScroll();
      const element = document.createElement('div');
      const timer = new LocalScrollTimer(10);
      const scroll = jest.fn();
      Object.defineProperty(viewport, 'horizontalScroll', { value: element });
      Object.assign(viewport, {
        localScrollTimer: timer,
        localScrollService: { scroll, hasPendingScroll: () => false },
      });
      timer.latestScrollUpdate('rgCol');
      jest.setSystemTime(1_001);
      element.scrollLeft = 57_882;
      await viewport.applyScroll('rgCol', {
        target: element,
      } as unknown as UIEvent);
      element.scrollLeft = 0;
      timer.setCoordinate({ dimension: 'rgCol', coordinate: 0 });
      jest.advanceTimersByTime(60);
      expect(scroll).toHaveBeenCalledWith(
        0,
        'rgCol',
        undefined,
        undefined,
        false,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('still accepts wheel input and external focus navigation during a pending write', async () => {
    for (const outside of [false, true]) {
      const publish = jest.fn();
      const apply = jest.fn();
      const service = new LocalScrollService({
        runScroll: publish,
        applyScroll: apply,
      });
      service.setParams({ contentSize: 60_000, clientSize: 1_878 }, 'rgCol');
      const pending = service.setScroll({ dimension: 'rgCol', coordinate: 0 });
      service.scroll(120, 'rgCol', false, outside ? undefined : 120, outside);
      await flushFrame();
      await pending;
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ coordinate: 120, outside }),
      );
      expect(apply).not.toHaveBeenCalled();
    }
  });

  it.each(['viewport', 'scrollbar'] as const)(
    'keeps the %s method pending until its physical write completes',
    async (kind) => {
      let finish!: () => void;
      const physical = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const component =
        kind === 'viewport'
          ? new RevogrViewportScroll()
          : new RevogrScrollVirtual();
      Object.assign(component, {
        dimension: 'rgCol',
        localScrollTimer: new LocalScrollTimer(),
        localScrollService: { setScroll: () => physical },
      });
      let completed = false;
      const scrolling = component
        .setScroll({ dimension: 'rgCol', coordinate: 0 })
        .then(() => {
          completed = true;
        });
      await Promise.resolve();
      expect(completed).toBe(false);
      finish();
      await scrolling;
      expect(completed).toBe(true);
    },
  );

  it('keeps the public API pending through both axes and all physical pane writes', async () => {
    const publish = jest.fn();
    const scrollingService = new GridScrollingService(publish);
    const physical: ViewPortScrollEvent[] = [];
    const local = new LocalScrollService({
      runScroll: jest.fn(),
      applyScroll: (event) => {
        physical.push(event);
        return event.coordinate;
      },
    });
    local.setParams({ contentSize: 60_000, clientSize: 1_878 }, 'rgCol');
    local.setParams({ contentSize: 28_000, clientSize: 628 }, 'rgRow');
    scrollingService.registerElements({
      rgCol: [{ setScroll: (event) => local.setScroll(event) }],
    });
    const viewport = Object.create(
      ViewportService.prototype,
    ) as ViewportService;
    Object.assign(viewport, { config: { scrollingService } });
    const grid = new RevoGridComponent();
    Object.assign(grid, { viewport });
    let completed = false;
    const scrolling = grid
      .scrollToCoordinate({ x: 30_000, y: 14_000 })
      .then(() => {
        completed = true;
      });
    await Promise.resolve();
    expect(completed).toBe(false);
    expect(physical).toHaveLength(0);
    expect(publish).not.toHaveBeenCalled();
    await flushFrame();
    await scrolling;
    expect(completed).toBe(true);
    expect(physical).toEqual(
      expect.arrayContaining([
        { dimension: 'rgCol', coordinate: 30_000 },
        { dimension: 'rgRow', coordinate: 14_000 },
      ]),
    );
    expect(publish).toHaveBeenCalledTimes(2);
  });
});
