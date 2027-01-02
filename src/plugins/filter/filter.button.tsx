import { h } from '@stencil/core';
import { ColumnRegular } from '@type';

export const FILTER_BUTTON_CLASS = 'rv-filter';
export const FILTER_BUTTON_ACTIVE = 'active';

export const FILTER_PROP = 'hasFilter';
export const AND_OR_BUTTON = 'and-or-button';
export const TRASH_BUTTON = 'trash-button';
export const REORDER_BUTTON = 'reorder-button';

type Props = {
  column: ColumnRegular;
  label?: string;
};
export const FilterButton = ({ column, label = 'Filter {column}' }: Props) => {
  const active = !!column?.[FILTER_PROP];
  const columnName = column.name || String(column.prop);
  return (
    <span class="filter-button-wrapper">
      <button
        type="button"
        aria-label={label.replace(/\{column\}/g, () => columnName)}
        class={{
          [FILTER_BUTTON_CLASS]: true,
          [FILTER_BUTTON_ACTIVE]: active,
        }}
      >
        <svg class="filter-img" viewBox="0 0 64 64" aria-hidden="true">
          <g stroke="none" stroke-width="1" fill="none" fill-rule="evenodd">
            <path
              d="M43,48 L43,56 L21,56 L21,48 L43,48 Z M53,28 L53,36 L12,36 L12,28 L53,28 Z M64,8 L64,16 L0,16 L0,8 L64,8 Z"
              fill="currentColor"
            ></path>
          </g>
        </svg>
      </button>
    </span>
  );
};

type TrashButtonProps = {
  ariaLabel: string;
  onClick?: (event: MouseEvent) => void;
};

export const TrashButton = ({ ariaLabel, onClick }: TrashButtonProps) => {
  return (
    <button
      type="button"
      class={{ [TRASH_BUTTON]: true }}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      <svg class="trash-img" viewBox="0 0 24 24">
        <path
          fill="currentColor"
          d="M9,3V4H4V6H5V19A2,2 0 0,0 7,21H17A2,2 0 0,0 19,19V6H20V4H15V3H9M7,6H17V19H7V6M9,8V17H11V8H9M13,8V17H15V8H13Z"
        />
      </svg>
    </button>
  );
};
type AndOrButtonProps = {
  text: string;
  onClick?: (event: MouseEvent) => void;
};

export const AndOrButton = ({ text, onClick }: AndOrButtonProps) => {
  return (
    <button
      type="button"
      class={{ [AND_OR_BUTTON]: true, 'light revo-button': true }}
      onClick={onClick}
    >
      {text}
    </button>
  );
};

type ReorderButtonProps = {
  ariaLabel: string;
  dragging?: boolean;
  dragOver?: boolean;
  onDragStart?: (event: DragEvent) => void;
  onDragEnd?: (event: DragEvent) => void;
  onDragOver?: (event: DragEvent) => void;
  onDragLeave?: (event: DragEvent) => void;
  onDrop?: (event: DragEvent) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
};

export const ReorderButton = ({
  ariaLabel,
  dragging,
  dragOver,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  onKeyDown,
}: ReorderButtonProps) => {
  return (
    <button
      type="button"
      class={{
        [REORDER_BUTTON]: true,
        'filter-row-dragging': !!dragging,
        'filter-row-drag-over': !!dragOver,
      }}
      draggable={true}
      title={ariaLabel}
      aria-label={ariaLabel}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onKeyDown={onKeyDown}
    >
      ::
    </button>
  );
};

export function isFilterBtn(e: Element) {
  if (e.classList.contains(FILTER_BUTTON_CLASS)) {
    return true;
  }
  return e?.closest(`.${FILTER_BUTTON_CLASS}`);
}
