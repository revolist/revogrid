# Test grid interactions

Use browser keyboard input to validate custom editors and cell renderers. After cancelling an edit, check that the editor closes, the original value remains, and the original cell regains both logical and browser focus. Press an arrow key immediately afterwards to verify that the grid receives the next key.

Core's [interaction checks](../e2e/helpers/interaction-contract.ts) accept a browser driver that presses a key, waits for the application update and reads the current state. The [browser fixtures](../e2e/interaction-contract.spec.ts) show how to read logical focus using `getFocused()` and identify the focused DOM cell using its role and an application-owned identifier. These test helpers live in the repository's E2E suite. They can qualify an integration before an export is added to the package.

Use [ACCESSIBILITY.md](../ACCESSIBILITY.md) for role, name and screen-reader checks. Cell selection is represented logically in the selection store and visually by the selection overlay. The current accessibility plugin assigns cell roles and indices. It does not emit `aria-selected` for range selection.

## Application-approved navigation

The [typed focus example](../e2e/fixtures/approved-grid-focus.ts) accepts a decision from the host application, validates the requested coordinates against the current view, and uses `setCellsFocus`, `scrollToRow` and `scrollToColumnIndex`. Its [browser fixture](../e2e/approved-grid-focus.spec.ts) checks refusal, a stale column identity and navigation to a row outside the mounted viewport.

Resolve coordinates in the current pane after approval. Sorting, filtering and column reordering can change which records occupy a visual index. The example uses zero-based coordinates in the main pane and checks the expected column property. An application that links approval to a particular record should resolve its own stable row identifier at the point of execution.

Use `getSelectedRange()` for selection bounds and project `getFocused()` to the fields the application authorizes. The focus result contains a row model, so return only the coordinates and allowed field identifiers. Public scrolling methods reveal content through the viewport lifecycle. For DOM completion, check the rendered cell when it becomes available.

Programmatic `setDataAt()` directly updates a cell. Application workflows that require the interactive `beforeedit` validation should use the supported editor workflow or validate explicitly before calling `setDataAt()`.

```sh
pnpm exec playwright test e2e/interaction-contract.spec.ts e2e/approved-grid-focus.spec.ts
```
