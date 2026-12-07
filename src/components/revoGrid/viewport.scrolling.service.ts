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
    const dimension = skipEvent && this.isPinnedColumn(key) ? key : e.dimension;
    const generation = (this.scrollGeneration[dimension] ?? 0) + 1;
    this.scrollGeneration[dimension] = generation;
    const scrolls: Promise<ViewPortScrollEvent | void>[] = [];
    let event = e;
    for (const elKey in skipEvent ? {} : this.elements) {
      // skip
      if (e.dimension === 'rgCol' && elKey === 'headerRow') {
        continue;
        // pinned column only
      }
      if (this.isPinnedColumn(key) && e.dimension === 'rgCol') {
        const changedEvent = this.changePinnedScroll(elKey, e, key);
        if (changedEvent) {
          scrolls.push(changedEvent);
        }
      } else {
        // Schedule every pane and scrollbar before waiting for a frame. A
        // sequential write leaves later panes free to feed back old geometry
        // while an earlier pane is already applying the new coordinate.
        scrolls.push(this.setScroll(this.elements[elKey], e));
      }
    }
    const updates = await Promise.all(scrolls);
    // A newer request may finish while an older frame is still resolving.
    // Completion of the older request must not restore its viewport position.
    if (this.scrollGeneration[dimension] !== generation) {
      return;
    }
    for (const update of updates) {
      if (update) event = update;
    }
    this.setViewport(
      dimension === e.dimension ? event : { ...event, dimension },
    );
  }

  private changePinnedScroll(
    elKey: string,
    e: ViewPortScrollEvent,
    key: DimensionColPin,
  ) {
    if (elKey === key || !e.delta) {
      return;
    }
    return this.changeScroll(this.elements[elKey], e);
  }

  private changeScroll(elements: ElementScroll[], e: ViewPortScrollEvent) {
    const scrolls: Promise<ViewPortScrollEvent | undefined>[] = [];
    for (const element of elements) {
      if (element.changeScroll) {
        scrolls.push(element.changeScroll(e));
      }
    }
    if (!scrolls.length) return;
    return Promise.all(scrolls).then((events) => events[events.length - 1]);
  }

  private async setScroll(elements: ElementScroll[], e: ViewPortScrollEvent) {
    await Promise.all(elements.map((element) => element.setScroll?.(e)));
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
