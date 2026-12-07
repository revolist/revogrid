import { columnTypes } from '@store';
import {
  DimensionColPin,
  ViewPortScrollEvent,
  ElementsScroll,
  ElementScroll,
  MultiDimensionType,
} from '@type';

export default class GridScrollingService {
  private elements: ElementsScroll = {};
  private scrollGeneration: Partial<Record<MultiDimensionType, number>> = {};
  constructor(
    private readonly setViewport: (
      e: ViewPortScrollEvent<MultiDimensionType>,
    ) => void,
  ) {}

  async proxyScroll(e: ViewPortScrollEvent, key?: string, skipEvent?: boolean) {
    const pinned = e.dimension === 'rgCol' && this.isPinnedColumn(key);
    const local = pinned && (skipEvent || !e.delta);
    const dimension = local ? key : e.dimension;
    const generation = (this.scrollGeneration[dimension] ?? 0) + 1;
    this.scrollGeneration[dimension] = generation;
    const updates =
      local || skipEvent
        ? []
        : await this.scrollElements(e, pinned ? key : undefined);

    // A newer request may finish while an older frame is still resolving.
    if (this.scrollGeneration[dimension] !== generation) {
      return;
    }
    const event = updates.reduce<ViewPortScrollEvent>(
      (latest, update) => update ?? latest,
      e,
    );
    this.setViewport(
      dimension === e.dimension ? event : { ...event, dimension },
    );
  }

  private scrollElements(e: ViewPortScrollEvent, pinned?: DimensionColPin) {
    const scrolls: Promise<ViewPortScrollEvent | void>[] = [];
    for (const elKey in this.elements) {
      if (
        elKey === pinned ||
        (e.dimension === 'rgCol' && elKey === 'headerRow')
      )
        continue;
      this.queuePaneScrolls(scrolls, this.elements[elKey], e, !!pinned);
    }
    // Schedule all writes together so no pane can publish old geometry before
    // the other panes and scrollbars have received the new coordinate.
    return Promise.all(scrolls);
  }

  private queuePaneScrolls(
    scrolls: Promise<ViewPortScrollEvent | void>[],
    elements: ElementScroll[],
    e: ViewPortScrollEvent,
    transferDelta: boolean,
  ) {
    for (const element of elements) {
      const scroll = transferDelta
        ? element.changeScroll?.(e)
        : element.setScroll?.(e);
      if (scroll) scrolls.push(scroll);
    }
  }

  /**
   * Silent scroll update for mobile devices when we have negative scroll top
   */
  async scrollSilentService(e: ViewPortScrollEvent, key?: string) {
    for (const elKey in this.elements) {
      // skip same element update
      if (elKey === key) {
        continue;
      }
      if (
        columnTypes.includes(key as DimensionColPin) &&
        (elKey === 'headerRow' ||
          columnTypes.includes(elKey as DimensionColPin))
      ) {
        for (const el of this.elements[elKey]) {
          await el.changeScroll?.(e, true);
        }
        continue;
      }
    }
  }

  private isPinnedColumn(key?: string): key is DimensionColPin {
    return !!key && ['colPinStart', 'colPinEnd'].includes(key);
  }

  registerElements(els: ElementsScroll) {
    this.elements = els;
  }

  /**
   * Register new element for farther scroll support
   * @param el - can be null if holder removed
   * @param key - element key
   */
  registerElement(el: ElementScroll | null | undefined, key: string) {
    if (!this.elements[key]) {
      this.elements[key] = [];
    }
    // new element added
    if (el) {
      this.elements[key].push(el);
    } else if (this.elements[key]) {
      // element removed
      delete this.elements[key];
    }
  }

  unregister() {
    this.elements = {};
  }
}
