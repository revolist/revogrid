import type { Action } from './sequence';

export type Row = {
  id: number;
  name: string;
  team: 'North' | 'South';
  status: 'Keep' | 'Drop';
};

export const pinnedRow: Row = {
  id: -1,
  name: 'Pinned',
  team: 'North',
  status: 'Keep',
};
export const defaultSize = { width: 520, height: 360 };
export const rowSize = 28;
export const largeRowCount = 15000;
export type Team = Row['team'];
export type ProjectedRow = Row | Team;

export function makeRows(generation = 0, count = 32): Row[] {
  return Array.from({ length: count }, (_, index) => ({
    id: generation * 100000 + index,
    name: `row-${generation}-${index}`,
    team: index < count / 2 ? 'North' : 'South',
    status: index % 2 ? 'Keep' : 'Drop',
  }));
}

export class GridModel {
  rows = makeRows();
  order?: 'asc' | 'desc';
  trimmedId?: number;
  grouped = false;
  northCollapsed = false;
  filter: Row['status'] | null = null;
  private pasteOrigin?: number;
  pin?: 'colPinStart' | 'colPinEnd';
  focus?: number;
  resizing = false;

  visible(): Row[] {
    return this.projected().filter(
      (row): row is Row => typeof row !== 'string',
    );
  }

  projected(): ProjectedRow[] {
    const matching = this.rows.filter(
      (row) =>
        row.id !== this.trimmedId &&
        (!this.filter || row.status === this.filter),
    );
    if (this.order === 'desc') {
      matching.reverse();
    }
    if (!this.grouped) {
      return matching;
    }

    // IDs increase in physical order, and neither edit nor paste changes IDs.
    // A group precedes its children even when its members are sorted descending.
    const teams: Team[] =
      this.order === 'desc' ? ['South', 'North'] : ['North', 'South'];
    return teams.flatMap((team): ProjectedRow[] => {
      const members = matching.filter((row) => row.team === team);
      if (members.length === 0) {
        return [];
      }
      return this.northCollapsed && team === 'North'
        ? [team]
        : [team, ...members];
    });
  }

  apply(action: Exclude<Action, { kind: 'mount' }>) {
    if (!['focus', 'key', 'pin', 'resize', 'export'].includes(action.kind)) {
      this.focus = undefined;
    }
    switch (action.kind) {
      case 'sort':
        this.order = action.order;
        break;
      case 'trim':
        this.trimmedId =
          action.index === null ? undefined : this.rows[action.index]?.id;
        break;
      case 'edit':
        // Opening and leaving an editor can move focus away from the selection.
        this.pasteOrigin = undefined;
        if (!action.cancel) {
          this.recordAt(action.row).name = action.value;
        }
        break;
      case 'replaceSource':
        this.rows = makeRows(action.generation);
        break;
      case 'replaceDuringEdit':
        this.pasteOrigin = undefined;
        this.rows = makeRows(action.generation);
        break;
      case 'select':
        this.pasteOrigin = action.start ?? 0;
        break;
      case 'paste':
        this.applyPaste(this.pasteStart(action.row), action.values);
        break;
      case 'churn':
        this.rows = makeRows(action.generation, largeRowCount);
        this.filter = 'Keep';
        this.order = action.order;
        break;
      case 'beginResize':
        this.resizing = true;
        break;
      case 'group':
        this.grouped = true;
        this.resizing = false;
        break;
      case 'ungroup':
        this.grouped = false;
        this.northCollapsed = false;
        break;
      case 'filter':
        this.filter = action.status;
        break;
      case 'clearSort':
        this.order = undefined;
        break;
      case 'toggleNorth':
        this.northCollapsed = !this.northCollapsed;
        if (this.northCollapsed || action.activateBy !== 'event') {
          this.pasteOrigin = undefined;
        }
        break;
      case 'focus':
        this.focus = action.row;
        this.pasteOrigin = action.row;
        break;
      case 'pin':
        this.pin = action.side ?? undefined;
        break;
      case 'key':
        if (this.focus === undefined) {
          throw new Error('Navigation requires focus');
        }
        this.focus++;
        this.pasteOrigin = this.focus;
        break;
      case 'scroll':
        this.pasteOrigin = undefined;
        break;
      case 'resize':
      case 'export':
        break;
    }
  }

  recordAt(index: number) {
    const row = this.projected()[index];
    if (!row || typeof row === 'string') {
      throw new Error(`Action requires a data row at ${index}`);
    }
    return row;
  }

  pasteStart(row?: number) {
    if (this.pasteOrigin === undefined) {
      throw new Error('Paste requires a selection');
    }
    if (row !== undefined && row !== this.pasteOrigin) {
      throw new Error(
        `Paste row ${row} does not match selection start ${this.pasteOrigin}`,
      );
    }
    return this.pasteOrigin;
  }

  private applyPaste(start: number, values: [string, string]) {
    values.forEach((value, offset) => {
      this.recordAt(start + offset).name = value;
    });
  }

  trimIndex(index: number) {
    if (!this.grouped) return index;
    // This fixture has two contiguous teams and one synthetic header per team.
    return index + (this.rows[index].team === 'North' ? 1 : 2);
  }
}
