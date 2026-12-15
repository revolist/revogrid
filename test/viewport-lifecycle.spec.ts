import { RevogrViewportScroll } from '../src/components/scroll/revogr-viewport-scroll';

describe('viewport resize lifecycle', () => {
  const originalObserver = globalThis.ResizeObserver;
  const observers: { observe: jest.Mock; disconnect: jest.Mock }[] = [];
  const ResizeObserverMock = jest.fn(() => {
    const observer = { observe: jest.fn(), disconnect: jest.fn() };
    observers.push(observer);
    return observer;
  });
  beforeEach(() => {
    observers.length = 0;
    ResizeObserverMock.mockClear();
    globalThis.ResizeObserver =
      ResizeObserverMock as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    globalThis.ResizeObserver = originalObserver;
  });

  it('restarts observation after every reconnect and releases each service', () => {
    const viewport = new RevogrViewportScroll();
    Object.defineProperty(viewport, 'horizontalScroll', {
      value: document.createElement('div'),
    });
    const ResizeService = ResizeObserverMock;

    viewport.connectedCallback();
    expect(ResizeService).not.toHaveBeenCalled();
    viewport.componentDidLoad();
    expect(ResizeService).toHaveBeenCalledTimes(1);
    viewport.componentDidLoad();
    expect(ResizeService).toHaveBeenCalledTimes(1);

    for (let cycle = 0; cycle < 3; cycle++) {
      const previous = observers[cycle];
      viewport.disconnectedCallback();
      expect(previous.disconnect).toHaveBeenCalledTimes(1);
      viewport.connectedCallback();
      expect(ResizeService).toHaveBeenCalledTimes(cycle + 2);
      expect(observers[cycle + 1].observe).toHaveBeenCalledWith(
        viewport.horizontalScroll,
      );
    }

    viewport.disconnectedCallback();
    viewport.disconnectedCallback();
    for (const service of observers) {
      expect(service.disconnect).toHaveBeenCalledTimes(1);
    }
  });
});

describe('viewport wheel forwarding', () => {
  it('discards native scroll feedback queued before a forwarded wheel delta', async () => {
    jest.useFakeTimers().setSystemTime(1_000);
    const frame = jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        callback(0);
        return 1;
      });
    try {
      const viewport = new RevogrViewportScroll();
      const element = document.createElement('div');
      Object.defineProperty(element, 'clientWidth', { value: 320 });
      const emit = jest.fn();
      viewport.contentWidth = 600;
      Object.defineProperties(viewport, {
        horizontalScroll: { value: element },
        scrollViewport: { value: { emit } },
        scrollchange: { value: { emit: jest.fn() } },
      });
      viewport.connectedCallback();
      await viewport.componentDidRender();

      await viewport.setScroll({ dimension: 'rgCol', coordinate: 120 });
      expect(element.scrollLeft).toBe(120);

      jest.advanceTimersByTime(5);
      await viewport.applyScroll('rgCol', { target: element } as UIEvent);

      jest.advanceTimersByTime(5);
      await viewport.changeScroll({
        dimension: 'rgCol',
        coordinate: 0,
        delta: 80,
      });
      expect(element.scrollLeft).toBe(200);

      jest.advanceTimersByTime(60);
      expect(emit).not.toHaveBeenCalled();

      await viewport.setScroll({ dimension: 'rgCol', coordinate: 200 });
      jest.advanceTimersByTime(5);
      element.scrollLeft = 240;
      await viewport.applyScroll('rgCol', { target: element } as UIEvent);
      jest.advanceTimersByTime(60);
      expect(emit).toHaveBeenCalledTimes(1);
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({ dimension: 'rgCol', coordinate: 240 }),
      );
    } finally {
      frame.mockRestore();
      jest.useRealTimers();
    }
  });
});
