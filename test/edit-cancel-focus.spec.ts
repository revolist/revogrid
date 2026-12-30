import { EditCancelFocus } from '../src/components/overlay/edit-cancel-focus';
import { DataStore } from '../src/store/dataSource';
import { SelectionStore } from '../src/store/selection';
import type {
  ColumnRegular,
  DataType,
  DimensionCols,
  DimensionRows,
} from '../src/types';

describe('edit cancellation lifecycle', () => {
  function createEdit() {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const selection = new SelectionStore();
    selection.setFocus({ x: 0, y: 0 }, { x: 0, y: 0 });
    selection.setEdit('draft');
    const closeEdit = jest.fn(async () => selection.setEdit(false));

    const colData = new DataStore<ColumnRegular, DimensionCols>('rgCol');
    colData.updateData([{ prop: 'name' }]);
    const dataStore = new DataStore<DataType, DimensionRows>('rgRow');
    dataStore.updateData([{ name: 'Original' }]);

    const context = {
      element,
      selectionStore: selection.store,
      colData: colData.store,
      dataStore: dataStore.store,
    };
    const focus = new EditCancelFocus();
    const editor = document.createElement('revogr-edit');
    element.appendChild(editor);

    return { closeEdit, context, editor, focus };
  }

  function pauseCancellation(editor: HTMLRevogrEditElement) {
    let finish!: () => void;
    editor.cancelChanges = () =>
      new Promise<void>((resolve) => (finish = resolve));
    return () => finish();
  }

  afterEach(() => {
    document.body.textContent = '';
  });

  it('discards a delayed cancellation after the overlay reconnects', async () => {
    const { closeEdit, context, editor, focus } = createEdit();
    const finish = pauseCancellation(editor);
    const cancellation = focus.cancel(context, editor, closeEdit);

    context.element.remove();
    focus.clear();
    document.body.appendChild(context.element);

    finish();
    await cancellation;

    expect(closeEdit).not.toHaveBeenCalled();
    expect(context.selectionStore.get('edit')?.val).toBe('draft');
  });

  it('lets the newest cancellation close the editor once', async () => {
    const { closeEdit, context, editor, focus } = createEdit();
    const finishFirst = pauseCancellation(editor);
    const first = focus.cancel(context, editor, closeEdit);
    const finishSecond = pauseCancellation(editor);
    const second = focus.cancel(context, editor, closeEdit);

    finishFirst();
    await first;
    expect(closeEdit).not.toHaveBeenCalled();

    finishSecond();
    await second;
    expect(closeEdit).toHaveBeenCalledTimes(1);
    expect(context.selectionStore.get('edit')).toBeNull();
  });
});
