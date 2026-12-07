import type { DimensionType, ViewPortScrollEvent } from '@type';
import {
  getScrollDimension,
  type ScrollDimension,
} from './scroll.dimension.helpers';

interface Config {
  skipAnimationFrame?: boolean;
  // scroll event inited and direction cached
  // scrollingService.proxyScroll get tiggered
  // setScroll event called from scrollingService
  runScroll(e: ViewPortScrollEvent): void;
  // all operation finished, apply scroll values
  // Return the browser-applied physical coordinate when it rounds/clamps a write.
  applyScroll(e: ViewPortScrollEvent): number | void;
}

type Params = {
  contentSize: number;
  virtualContentSize?: number;
  clientSize: number;
  virtualSize: number;
  maxSize?: number;
  maxScrollSize?: number;
  scrollDimension?: ScrollDimension;
};

const initialParams: Params = {
  contentSize: 0,
  clientSize: 0,
  virtualSize: 0,
  maxSize: 0,
};
const NO_COORDINATE = -1;

/** Apply a physical coordinate and return the browser's actual position. */
export function applyScrollCoordinate(
  element: HTMLElement,
  property: 'scrollTop' | 'scrollLeft',
  coordinate: number,
): number {
  const current = element[property];
  // Reach zero exactly so the viewport can release upward wheel events.
  if (
    current === coordinate ||
    (coordinate !== 0 && Math.abs(current - coordinate) < 1)
  ) {
    return current;
  }
  element[property] = coordinate;
  return element[property];
}

/**
 * Based on content size, client size and virtual size
 * return full size
 */
export function getContentSize(
  contentSize: number,
  clientSize: number,
  virtualSize = 0,
): number {
  return getScrollDimension({
    contentSize,
    clientSize,
    virtualSize,
  }).physicalContentSize;
}

export default class LocalScrollService {
  private pendingScroll: Record<DimensionType, (() => void) | null> = {
    rgRow: null,
    rgCol: null,
  };
  // Last browser-applied or observed physical position, never a proposed wheel position.
  private previousScroll: Record<DimensionType, number> = {
    rgRow: NO_COORDINATE,
    rgCol: NO_COORDINATE,
  };
  private previousLogicalScroll: Record<DimensionType, number> = {
    rgRow: 0,
    rgCol: 0,
  };
  private previousScrollGeometry: Partial<
    Record<DimensionType, ScrollDimension>
  > = {};
  private params: Record<DimensionType, Params> = {
    rgRow: { ...initialParams },
    rgCol: { ...initialParams },
  };

  constructor(private cfg: Config) {}

  setParams(params: Params, dimension: DimensionType) {
    const scrollDimension = getScrollDimension(params);
    this.previousScrollGeometry[dimension] ??= scrollDimension;
    const virtualContentSize = scrollDimension.physicalContentSize;
    this.params[dimension] = {
      ...params,
      maxSize: virtualContentSize - params.clientSize,
      virtualContentSize,
      scrollDimension,
    };
  }

  hasPendingScroll(dimension: DimensionType): boolean {
    return this.pendingScroll[dimension] !== null;
  }

  // apply scroll values after scroll done
  async setScroll(e: ViewPortScrollEvent) {
    this.cancelScroll(e.dimension);

    const frame = new Promise<void>((resolve) => {
      const id = this.cfg.skipAnimationFrame
        ? undefined
        : window.requestAnimationFrame(() => resolve());
      this.pendingScroll[e.dimension] = () => {
        if (id !== undefined) window.cancelAnimationFrame(id);
        resolve();
      };
      if (id === undefined) resolve();
    });
    const cancel = this.pendingScroll[e.dimension];
    await frame;
    // A replacement may arrive after the frame resolves but before the write.
    if (this.pendingScroll[e.dimension] !== cancel) {
      return;
    }
    this.pendingScroll[e.dimension] = null;

    const params = this.getParams(e.dimension);
    e.coordinate = Math.ceil(e.coordinate);
    this.previousLogicalScroll[e.dimension] = this.wrapLogicalCoordinate(
      e.coordinate,
      params,
    );
    const physicalCoordinate = this.toPhysicalCoordinate(e.coordinate, params);
    const appliedCoordinate = this.cfg.applyScroll({
      ...e,
      coordinate: physicalCoordinate,
    });
    this.previousScroll[e.dimension] = this.wrapPhysicalCoordinate(
      appliedCoordinate ?? physicalCoordinate,
      params,
    );
    this.previousScrollGeometry[e.dimension] = params.scrollDimension;
  }

  async setScrollByDelta(
    e: ViewPortScrollEvent,
    currentPhysicalCoordinate: number,
  ): Promise<ViewPortScrollEvent> {
    const params = this.getParams(e.dimension);
    const baseCoordinate =
      this.previousScroll[e.dimension] === NO_COORDINATE
        ? this.toLogicalCoordinate(currentPhysicalCoordinate, params)
        : this.previousLogicalScroll[e.dimension];
    const coordinate = this.wrapLogicalCoordinate(
      baseCoordinate + (e.delta ?? 0),
      params,
    );
    const nextEvent = {
      ...e,
      coordinate,
    };
    await this.setScroll(nextEvent);
    return nextEvent;
  }

  /**
   * On scroll event started
   */
  scroll(
    coordinate: number,
    dimension: DimensionType,
    force = false,
    delta?: number,
    outside = false,
  ) {
    const nativeScroll = typeof delta !== 'number';
    const param = this.getParams(dimension);
    // A column/pane change can clamp the browser's old scroll position before
    // the frame applying a newer request. That feedback (including resize
    // reconciliation) must not cancel the requested write. A delayed forced
    // reconciliation can also arrive after geometry has already settled.
    // Real native input at stable geometry, wheel input and explicit focus
    // navigation can still supersede it.
    if (
      nativeScroll &&
      !outside &&
      this.hasPendingScroll(dimension) &&
      (force || this.hasGeometryChanged(dimension, param.scrollDimension))
    ) {
      return;
    }
    // Native feedback must not cancel an unapplied newer scroll. Wheel events
    // can share a DOM coordinate before the next frame and still carry input.
    if (
      !force &&
      nativeScroll &&
      this.previousScroll[dimension] === coordinate
    ) {
      return;
    }
    this.cancelScroll(dimension);

    const logicalCoordinate = this.toLogicalScrollCoordinate(
      coordinate,
      dimension,
      param,
      delta,
    );
    // let component know about scroll event started
    this.cfg.runScroll({
      dimension: dimension,
      coordinate: logicalCoordinate,
      delta,
      outside,
    });
    this.previousLogicalScroll[dimension] = logicalCoordinate;
    if (nativeScroll) {
      this.previousScroll[dimension] = coordinate;
      this.previousScrollGeometry[dimension] = param.scrollDimension;
    }
  }

  private hasGeometryChanged(
    dimension: DimensionType,
    current?: ScrollDimension,
  ) {
    const previous = this.previousScrollGeometry[dimension];
    return (
      previous?.contentSize !== current?.contentSize ||
      previous?.clientSize !== current?.clientSize ||
      previous?.viewportSize !== current?.viewportSize ||
      previous?.physicalScrollSize !== current?.physicalScrollSize
    );
  }

  private getParams(dimension: DimensionType): Params {
    return this.params[dimension];
  }

  // check if scroll outside of region to avoid looping
  private wrapPhysicalCoordinate(c: number, param: Params): number {
    if (c < 0) {
      return NO_COORDINATE;
    }

    if (typeof param.maxSize === 'number' && c > param.maxSize) {
      return param.maxSize;
    }
    return c;
  }

  private wrapLogicalCoordinate(c: number, param: Params): number {
    if (c < 0) {
      return 0;
    }
    return Math.min(c, param.scrollDimension?.logicalScrollSize ?? c);
  }

  // prevent already started scroll, performance optimization
  private cancelScroll(dimension: DimensionType) {
    this.pendingScroll[dimension]?.();
    this.pendingScroll[dimension] = null;
  }

  private toLogicalScrollCoordinate(
    coordinate: number,
    dimension: DimensionType,
    param: Params,
    delta?: number,
  ): number {
    const scrollDimension = param.scrollDimension;
    if (!scrollDimension) {
      return coordinate;
    }
    if (typeof delta === 'number' && scrollDimension.isCompressed) {
      const base =
        this.previousScroll[dimension] === NO_COORDINATE
          ? scrollDimension.toLogicalCoordinate(coordinate - delta)
          : this.previousLogicalScroll[dimension];
      return scrollDimension.toLogicalCoordinate(
        scrollDimension.toPhysicalCoordinate(base + delta),
      );
    }
    return scrollDimension.toLogicalCoordinate(coordinate);
  }

  private toPhysicalCoordinate(coordinate: number, param: Params): number {
    return (
      param.scrollDimension?.toPhysicalCoordinate(coordinate) ?? coordinate
    );
  }

  private toLogicalCoordinate(coordinate: number, param: Params): number {
    return param.scrollDimension?.toLogicalCoordinate(coordinate) ?? coordinate;
  }
}
