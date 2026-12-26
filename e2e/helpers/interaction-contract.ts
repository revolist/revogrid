type CellFocus = {
  logicalCell: string | null;
  browserCell: string | null;
};

type KeyboardDriver = {
  press(key: string): Promise<void>;
  readFocus(): Promise<CellFocus>;
};

type EditDriver<Value> = KeyboardDriver & {
  readEdit(): Promise<{
    editorOpen: boolean;
    value: Value;
    commits: number;
  }>;
};

function assertCellFocus(actual: CellFocus, cell: string, operation: string) {
  if (actual.logicalCell !== cell || actual.browserCell !== cell) {
    throw new Error(
      `${operation} expected logical and DOM focus on ${cell}. ` +
        `Received logical ${actual.logicalCell}, DOM ${actual.browserCell}.`,
    );
  }
}

/** The driver resolves current cells after each key, including after a rerender. */
export async function checkGridNavigation(
  driver: KeyboardDriver,
  steps: readonly { key: string; cell: string }[],
) {
  for (const { key, cell } of steps) {
    await driver.press(key);
    assertCellFocus(await driver.readFocus(), cell, key);
  }
}

/** Start the check with the editor open and a changed draft. */
export async function checkEditorCancellation<Value>(
  driver: EditDriver<Value>,
  origin: string,
) {
  const before = await driver.readEdit();
  if (!before.editorOpen) {
    throw new Error('Expected an open editor before Escape.');
  }
  await driver.press('Escape');
  const after = await driver.readEdit();
  if (after.editorOpen) {
    throw new Error('Escape did not close the editor.');
  }
  if (
    after.commits !== before.commits ||
    !Object.is(after.value, before.value)
  ) {
    throw new Error('Escape committed an edit.');
  }
  assertCellFocus(await driver.readFocus(), origin, 'Escape');
}
