import { GridModel, type Row } from './model';

export type Action =
  | { kind: 'mount' }
  | { kind: 'sort'; order: 'asc' | 'desc' }
  | { kind: 'clearSort' }
  | { kind: 'filter'; status: Row['status'] | null }
  | { kind: 'trim'; index: number | null }
  | { kind: 'edit'; row: number; value: string; cancel?: true }
  | { kind: 'replaceDuringEdit'; generation: number }
  | { kind: 'replaceSource'; generation: number }
  | { kind: 'select'; start?: number; end: number }
  | { kind: 'paste'; row?: number; values: [string, string] }
  | { kind: 'churn'; generation: number; order: 'asc' | 'desc' }
  | { kind: 'beginResize'; delta: number }
  | { kind: 'group' }
  | { kind: 'ungroup' }
  | { kind: 'toggleNorth'; activateBy?: 'event' }
  | { kind: 'resize'; width: number; height: number }
  | { kind: 'scroll'; row: number; column: number }
  | { kind: 'focus'; row: number }
  | { kind: 'pin'; side: 'colPinStart' | 'colPinEnd' | null }
  | { kind: 'key'; key: 'ArrowDown' }
  | { kind: 'export' };

export const sequenceVersion = 2;
export const corpus = [19, 41, 73, 101, 137, 211, 307, 401, 503, 601];

export function generateActions(seed: number, steps: number): Action[] {
  const model = new GridModel();
  const actions: Action[] = [{ kind: 'mount' }];
  let state = seed >>> 0;
  let generation = 1;
  const choose = (count: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * count);
  };
  const order = () => (choose(2) ? ('asc' as const) : ('desc' as const));
  const value = () => `value-${choose(100000)}`;
  const pin = (): 'colPinStart' | 'colPinEnd' =>
    choose(2) ? 'colPinStart' : 'colPinEnd';
  const resize = (): Extract<Action, { kind: 'resize' }> => ({
    kind: 'resize',
    width: 430 + choose(80),
    height: 310 + choose(85),
  });
  const add = (...actionsToAdd: Exclude<Action, { kind: 'mount' }>[]) => {
    for (const action of actionsToAdd) {
      model.apply(action);
      actions.push(action);
    }
  };
  const paste = (row: number): Exclude<Action, { kind: 'mount' }>[] => [
    { kind: 'select', start: row, end: row + 1 },
    { kind: 'paste', row, values: [value(), value()] },
  ];
  const records = (consecutive = false) => {
    const projection = model.projected();
    return projection.flatMap((row, index) =>
      typeof row !== 'string' &&
      (!consecutive || typeof projection[index + 1] === 'object')
        ? [index]
        : [],
    );
  };
  const searchRow = (consecutive = false) => {
    const indexes = records(consecutive);
    return indexes[choose(indexes.length)];
  };

  // Exercise edit invalidation, gesture cleanup and projection changes on one grid.
  add({ kind: 'sort', order: order() });
  add(
    { kind: 'edit', row: choose(3), value: value() },
    { kind: 'replaceDuringEdit', generation: generation++ },
    { kind: 'edit', row: choose(3), value: value(), cancel: true },
    { kind: 'select', end: 1 },
    { kind: 'trim', index: model.order === 'desc' ? 30 : 1 },
    { kind: 'paste', values: [value(), value()] },
    { kind: 'trim', index: null },
    { kind: 'clearSort' },
    { kind: 'beginResize', delta: 15 + choose(20) },
    { kind: 'group' },
    { kind: 'toggleNorth' },
    { kind: 'filter', status: choose(2) ? 'Keep' : 'Drop' },
    { kind: 'sort', order: order() },
  );
  add(
    ...paste(searchRow(true)),
    { kind: 'focus', row: searchRow(true) },
    { kind: 'pin', side: pin() },
    resize(),
    { kind: 'key', key: 'ArrowDown' },
    { kind: 'export' },
  );

  const statuses = [null, 'Keep', 'Drop'] as const;
  while (actions.length < steps - 2) {
    const candidates: (() => Exclude<Action, { kind: 'mount' }>[])[] = [
      () => [{ kind: 'sort', order: order() }],
      () => [{ kind: 'clearSort' }],
      () => [{ kind: 'filter', status: statuses[choose(statuses.length)] }],
      () => [{ kind: 'edit', row: searchRow(), value: value() }],
      () => [{ kind: 'edit', row: searchRow(), value: value(), cancel: true }],
      () => paste(searchRow(true)),
      () => [{ kind: 'pin', side: model.pin ? null : pin() }],
      () => [resize()],
      () => [{ kind: 'scroll', row: searchRow(), column: model.pin ? 2 : 3 }],
      () => [
        { kind: 'focus', row: searchRow(true) },
        { kind: 'key', key: 'ArrowDown' },
      ],
      () => [{ kind: 'export' }],
    ];
    if (model.grouped) {
      candidates.push(
        () => [{ kind: 'toggleNorth', activateBy: 'event' }],
        () => [{ kind: 'ungroup' }],
      );
    } else {
      candidates.push(
        () => [{ kind: 'group' }],
        () => [
          { kind: 'trim', index: choose(model.rows.length) },
          ...paste(0),
          { kind: 'trim', index: null },
        ],
        () => [{ kind: 'replaceSource', generation: generation++ }],
      );
    }
    const next = candidates[choose(candidates.length)]();
    if (actions.length + next.length > steps - 2) {
      break;
    }
    add(...next);
  }
  if (model.grouped) {
    add({ kind: 'ungroup' });
  }
  add({ kind: 'churn', generation: generation++, order: order() });
  return actions;
}
