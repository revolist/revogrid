import {
  Component,
  Event,
  EventEmitter,
  h,
  Method,
  Element,
  Prop,
  Host,
  Listen,
  State,
} from '@stencil/core';

import GridResizeService from '../revoGrid/viewport.resize.service';
import LocalScrollService, {
  applyScrollCoordinate,
  getContentSize,
} from '../../services/local.scroll.service';
import { LocalScrollTimer } from '../../services/local.scroll.timer';
import {
  CONTENT_SLOT,
  FOOTER_SLOT,
  HEADER_SLOT,
} from '../revoGrid/viewport.helpers';
import type {
  DimensionCols,
  DimensionType,
  ElementScroll,
  ScrollCoordinateEvent,
  ViewPortResizeEvent,
  ViewPortScrollEvent,
} from '@type';

type Delta = 'deltaX' | 'deltaY';
type LocalScrollEvent = {
  preventDefault(): void;
  shiftKey?: boolean;
} & { [x in Delta]: number };

/**
 * Viewport scroll component for RevoGrid
 * @slot - content
 * @slot header - header
 * @slot footer - footer
 */
@Component({
  tag: 'revogr-viewport-scroll',
  styleUrl: 'revogr-viewport-scroll-style.scss',
})
export class RevogrViewportScroll implements ElementScroll {
  /**
   * Enable row header
   */
  @Prop() readonly rowHeader: boolean;

  /**
   * Width of inner content
   */
  @Prop() contentWidth = 0;
  /**
   * Height of inner content
   */
  @Prop() contentHeight = 0;

  @Prop() colType!: DimensionCols | 'rowHeaders';

  @Prop() noHorizontalScrollTransfer = false;

  /** Enable keyboard access to overflowing vertical viewports. */
  @Prop() accessible = false;

  @State() hasVerticalScroll = false;

  /**
   * Before scroll event
   */
  @Event({ eventName: 'scrollviewport', bubbles: true })
  scrollViewport: EventEmitter<ViewPortScrollEvent>;
  /**
   * Viewport resize
   */
  @Event({ eventName: 'resizeviewport' })
  resizeViewport: EventEmitter<ViewPortResizeEvent>;

  /**
   * Triggered on scroll change, can be used to get information about scroll visibility
   */
  @Event() scrollchange: EventEmitter<{
    type: DimensionType;
    hasScroll: boolean;
  }>;

  /**
   * Silently scroll to coordinate
   * Made to align negative coordinates for mobile devices
   */
  @Event({ eventName: 'scrollviewportsilent' })
  silentScroll: EventEmitter<ViewPortScrollEvent>;

  @Element() horizontalScroll: HTMLElement;

  private verticalScroll?: HTMLElement;
  private innerContent?: HTMLElement;
  private header?: HTMLElement;
  private footer?: HTMLElement;

  /**
   * Static functions to bind wheel change
   */
  private horizontalMouseWheel: (e: Partial<LocalScrollEvent>) => void;
  private verticalMouseWheel: (e: Partial<LocalScrollEvent>) => void;

  private resizeService?: GridResizeService;
  private hasLoaded = false;
  private localScrollService: LocalScrollService;
  private localScrollTimer: LocalScrollTimer;

  @Method() async setScroll(e: ViewPortScrollEvent) {
    this.localScrollTimer.latestScrollUpdate(e.dimension);
    await this.localScrollService?.setScroll(e);
  }

  /**
   * update on delta in case we don't know existing position or external change
   * @param e
   */
  @Method() async changeScroll(e: ViewPortScrollEvent, silent = false) {
    if (silent) {
      if (e.coordinate && this.verticalScroll) {
        switch (e.dimension) {
          // for mobile devices to skip negative scroll loop. only on vertical scroll
          case 'rgRow':
            this.verticalScroll.style.transform = `translateY(${-1 * e.coordinate}px)`;
            break;
        }
      }
      return;
    }
    if (e.delta) {
      let currentPhysicalCoordinate = 0;
      switch (e.dimension) {
        case 'rgCol':
          currentPhysicalCoordinate = this.horizontalScroll.scrollLeft;
          break;
        case 'rgRow':
          currentPhysicalCoordinate = this.verticalScroll?.scrollTop ?? 0;
          break;
      }
      return (
        this.localScrollService?.setScrollByDelta(
          e,
          currentPhysicalCoordinate,
        ) ?? e
      );
    }
    return e;
  }

  /**
   * Dispatch this event to trigger vertical mouse wheel from plugins
   */
  @Listen('mousewheel-vertical') mousewheelVertical({
    detail: e,
  }: CustomEvent<LocalScrollEvent>) {
    this.verticalMouseWheel(e);
  }
  /**
   * Dispatch this event to trigger horizontal mouse wheel from plugins
   */
  @Listen('mousewheel-horizontal') mousewheelHorizontal({
    detail: e,
  }: CustomEvent<LocalScrollEvent>) {
    this.horizontalMouseWheel(e);
  }
  /**
   * Allows to use outside listener
   */
  @Listen('scroll-coordinate') scrollApply({
    detail: { type, coordinate },
  }: CustomEvent<ScrollCoordinateEvent>) {
    this.applyOnScroll(type, coordinate, true);
  }

  connectedCallback() {
    /**
     * Bind scroll functions for farther usage
     */
    // allow mousewheel for all devices including mobile
    this.verticalMouseWheel = this.onVerticalMouseWheel.bind(
      this,
      'rgRow',
      'deltaY',
    );
    this.horizontalMouseWheel = this.onHorizontalMouseWheel.bind(
      this,
      'rgCol',
      'deltaX',
    );
    this.localScrollTimer = new LocalScrollTimer(
      'ontouchstart' in document.documentElement ? 0 : 10,
    );
    /**
     * Create local scroll service
     */
    this.localScrollService = new LocalScrollService({
      // to improve safari smoothnes on scroll
      // skipAnimationFrame: isSafariDesktop(),
      runScroll: (e) => this.scrollViewport.emit(e),
      readScrollPosition: (dimension) =>
        dimension === 'rgCol'
          ? this.horizontalScroll.scrollLeft
          : this.verticalScroll?.scrollTop,
      readScrollLimit: (dimension) => {
        const element = this.verticalScroll;
        if (dimension === 'rgRow')
          return element && element.scrollHeight - element.clientHeight;
        return (
          this.horizontalScroll.scrollWidth - this.horizontalScroll.clientWidth
        );
      },
      prepareHorizontalScroll: () => {
        if (this.colType === 'rgCol') this.setHorizontalScrollParams();
      },
      applyScroll: (e) => {
        let coordinate = e.coordinate;
        switch (e.dimension) {
          case 'rgCol':
            coordinate = applyScrollCoordinate(
              this.horizontalScroll,
              'scrollLeft',
              e.coordinate,
            );
            break;
          case 'rgRow':
            if (this.verticalScroll) {
              coordinate = applyScrollCoordinate(
                this.verticalScroll,
                'scrollTop',
                e.coordinate,
              );
              // for mobile devices to skip negative scroll loop. only on vertical scroll
              if (this.verticalScroll.style.transform) {
                this.verticalScroll.style.transform = '';
              }
            }
            break;
        }
        this.localScrollTimer.setCoordinate({ ...e, coordinate });
        return coordinate;
      },
    });
    if (this.hasLoaded) {
      this.initResizeService();
    }
  }

  componentDidLoad() {
    this.hasLoaded = true;
    this.initResizeService();
  }

  private initResizeService() {
    if (this.resizeService) return;
    // track viewport resize
    this.resizeService = new GridResizeService(
      this.horizontalScroll,
      (entry) => {
        const els: Partial<
          Record<
            DimensionType,
            {
              size: number;
              contentSize: number;
              scroll: number;
              noScroll: boolean;
            }
          >
        > = {};

        let calculatedHeight = entry.height || 0;
        if (calculatedHeight) {
          calculatedHeight -=
            (this.header?.clientHeight ?? 0) + (this.footer?.clientHeight ?? 0);
        }
        els.rgRow = {
          size: calculatedHeight,
          contentSize: this.contentHeight,
          scroll: this.verticalScroll?.scrollTop ?? 0,
          noScroll: false,
        };
        const calculatedWidth = entry.width || 0;
        els.rgCol = {
          size: calculatedWidth,
          contentSize: this.contentWidth,
          scroll: this.horizontalScroll.scrollLeft,
          noScroll: this.colType !== 'rgCol',
        };
        this.setScrollParams({
          rgRow: calculatedHeight,
          rgCol: calculatedWidth,
        });
        // Process changes in order: width first, then height
        const dimensions: DimensionType[] = ['rgCol', 'rgRow'];
        for (const dimension of dimensions) {
          const item = els[dimension];
          if (!item) continue;
          this.resizeViewport.emit({
            dimension,
            size: item.size,
            rowHeader: this.rowHeader,
          });
          if (item.noScroll) {
            continue;
          }
          this.localScrollService?.scroll(item.scroll ?? 0, dimension, true);
          // track scroll visibility on outer element change
          this.setScrollVisibility(dimension, item.size, item.contentSize);
        }
      },
      [this.footer, this.header],
    );
  }

  /**
   * Check if scroll present or not per type
   * Trigger this method on inner content size change or on outer element size change
   * If inner content bigger then outer size then scroll is present and mousewheel binding required
   * @param type - dimension type 'rgRow/y' or 'rgCol/x'
   * @param size - outer content size
   * @param innerContentSize - inner content size
   */
  setScrollVisibility(
    type: DimensionType,
    size: number,
    innerContentSize: number,
  ) {
    // test if scroll present
    const hasScroll = size < innerContentSize;
    let el: HTMLElement | undefined;
    // event reference for binding
    switch (type) {
      case 'rgCol':
        el = this.horizontalScroll;
        break;
      case 'rgRow':
        el = this.verticalScroll;
        this.hasVerticalScroll = hasScroll;
        break;
    }
    // based on scroll visibility assign or remove class and event
    if (hasScroll) {
      el?.classList.add(`scroll-${type}`);
    } else {
      el?.classList.remove(`scroll-${type}`);
    }
    this.scrollchange.emit({ type, hasScroll });
  }

  disconnectedCallback() {
    this.resizeService?.destroy();
    this.resizeService = undefined;
  }

  async componentDidRender() {
    this.setScrollParams({
      rgRow: this.verticalScroll?.clientHeight ?? 0,
      rgCol: this.horizontalScroll.clientWidth,
    });
    this.setScrollVisibility(
      'rgRow',
      this.verticalScroll?.clientHeight ?? 0,
      this.contentHeight,
    );
    this.setScrollVisibility(
      'rgCol',
      this.horizontalScroll.clientWidth,
      this.contentWidth,
    );
  }

  private setScrollParams(clientSize: Record<DimensionType, number>) {
    this.localScrollService.setParams(
      {
        contentSize: this.contentHeight,
        clientSize: clientSize.rgRow,
        virtualSize: 0,
      },
      'rgRow',
    );

    this.setHorizontalScrollParams(clientSize.rgCol);
  }

  private setHorizontalScrollParams(clientSize?: number) {
    if (this.colType === 'rgCol' && this.innerContent) {
      const width = this.physicalContentWidth;
      if (this.innerContent.style.width !== width)
        this.innerContent.style.width = width;
    }
    this.localScrollService.setParams(
      {
        contentSize: this.contentWidth,
        clientSize: clientSize ?? this.horizontalScroll.clientWidth,
        virtualSize: 0,
      },
      'rgCol',
    );
  }

  private get physicalContentWidth() {
    return `${getContentSize(this.contentWidth, 0)}px`;
  }

  render() {
    const clientHeight = this.verticalScroll?.clientHeight ?? 0;
    // When content fits in the viewport (no scroll needed), don't inflate content-wrapper
    // to clientHeight — that would prevent inner-content-table from shrinking and push
    // rowPinEnd (footer) to the bottom instead of letting it follow the data rows.
    // For large/compressed grids (content > clientHeight), physicalContentHeight handles
    // the browser scroll-size compression correctly.
    const physicalContentHeight =
      this.contentHeight < clientHeight
        ? Math.max(this.contentHeight, 0)
        : getContentSize(this.contentHeight, clientHeight);
    const keyboardScrollable = this.accessible && this.hasVerticalScroll;
    return (
      <Host
        onWheel={this.horizontalMouseWheel}
        onScroll={(e: UIEvent) => this.applyScroll('rgCol', e)}
      >
        <div
          class="inner-content-table"
          ref={(el) => (this.innerContent = el)}
          style={{ width: this.physicalContentWidth }}
        >
          <div class="header-wrapper" ref={(e) => (this.header = e)}>
            <slot name={HEADER_SLOT} />
          </div>
          <div
            class="vertical-inner"
            tabIndex={keyboardScrollable ? 0 : undefined /* NOSONAR */}
            ref={(el) => (this.verticalScroll = el)}
            onWheel={this.verticalMouseWheel}
            onScroll={(e: MouseEvent) => this.applyScroll('rgRow', e)}
          >
            <div
              class="content-wrapper"
              style={{ height: `${physicalContentHeight}px` }}
            >
              <slot name={CONTENT_SLOT} />
            </div>
          </div>
          <div class="footer-wrapper" ref={(e) => (this.footer = e)}>
            <slot name={FOOTER_SLOT} />
          </div>
        </div>
      </Host>
    );
  }
  /**
   * Extra layer for scroll event monitoring, where MouseWheel event is not passing
   * We need to trigger scroll event in case there is no mousewheel event
   */
  @Method() async applyScroll(type: DimensionType, e: UIEvent) {
    if (!(e.target instanceof HTMLElement)) {
      return;
    }
    let scroll = 0;
    switch (type) {
      case 'rgCol':
        scroll = e.target.scrollLeft;
        break;
      case 'rgRow':
        scroll = e.target.scrollTop;
        break;
    }

    // for mobile devices to skip negative scroll loop
    if (scroll < 0) {
      this.silentScroll.emit({ dimension: type, coordinate: scroll });
      return;
    }
    this.applyOnScroll(type, scroll);
  }

  /**
   * Applies change on scroll event only if mousewheel event happened some time ago
   */
  private applyOnScroll(
    type: DimensionType,
    coordinate: number,
    outside = false,
  ) {
    const updateScroll = (current: number) => {
      this.localScrollService?.scroll(
        current,
        type,
        undefined,
        undefined,
        outside,
      );
      this.localScrollTimer.setCoordinateFromScroll({
        dimension: type,
        coordinate: current,
      });
    };
    // Let the service classify native input against the pending write and its
    // geometry before that write can replace the observed position.
    if (
      this.localScrollTimer.isReady(type, coordinate) ||
      this.localScrollService?.hasPendingScroll(type)
    ) {
      updateScroll(coordinate);
      return;
    }
    this.localScrollTimer.throttleLastScrollUpdate(type, coordinate, () => {
      // Deferred feedback can outlive a physical write. Focus uses its target.
      let current = coordinate;
      if (!outside) {
        current =
          type === 'rgCol'
            ? this.horizontalScroll.scrollLeft
            : this.verticalScroll?.scrollTop ?? coordinate;
      }
      updateScroll(current);
    });
  }

  /**
   * On vertical mousewheel event
   * @param type
   * @param delta
   * @param e
   */
  private onVerticalMouseWheel(
    type: DimensionType,
    delta: Delta,
    e: LocalScrollEvent,
  ) {
    // Some browsers report Shift + wheel as a vertical delta instead of deltaX.
    // Route it through the existing horizontal scroll path before it can move rows.
    if (e.shiftKey && !e.deltaX && e.deltaY) {
      this.horizontalMouseWheel({
        deltaX: e.deltaY,
        preventDefault: () => e.preventDefault?.(),
      });
      return;
    }

    const scrollTop = this.verticalScroll?.scrollTop ?? 0;
    const clientHeight = this.verticalScroll?.clientHeight ?? 0;
    const scrollHeight = this.verticalScroll?.scrollHeight ?? 0;

    // Detect if the user has reached the bottom
    const atBottom = scrollTop + clientHeight >= scrollHeight && e.deltaY > 0;
    const atTop = scrollTop === 0 && e.deltaY < 0;
    if (!atBottom && !atTop) {
      e.preventDefault?.();
    }
    const pos = scrollTop + e[delta];
    this.localScrollService?.scroll(pos, type, undefined, e[delta]);
    this.localScrollTimer.latestScrollUpdate(type);
  }

  /**
   * On horizontal mousewheel event
   * @param type
   * @param delta
   * @param e
   */
  private onHorizontalMouseWheel(
    type: DimensionType,
    delta: Delta,
    e: LocalScrollEvent,
  ) {
    if (!e.deltaX) {
      return;
    }
    // Claim horizontal gestures even at boundaries and in pinned panes, where
    // deltas can be forwarded. Otherwise macOS can start browser history navigation.
    e.preventDefault?.();
    const { scrollLeft, scrollWidth, clientWidth } = this.horizontalScroll;

    // Detect if the user has reached the right end
    const atRight = scrollLeft + clientWidth >= scrollWidth && e.deltaX > 0;

    // Detect if the user has reached the left end
    const atLeft = scrollLeft === 0 && e.deltaX < 0;
    if (this.noHorizontalScrollTransfer) {
      if (!atRight && !atLeft) {
        const nextScrollLeft = scrollLeft + e[delta];
        this.horizontalScroll.scrollLeft = nextScrollLeft;
        this.localScrollService?.scroll(
          this.horizontalScroll.scrollLeft,
          type,
          undefined,
          e[delta],
        );
        this.localScrollTimer.latestScrollUpdate(type);
      }
      return;
    }
    const pos = scrollLeft + e[delta];
    this.localScrollService?.scroll(pos, type, undefined, e[delta]);
    this.localScrollTimer.latestScrollUpdate(type);
  }
}
