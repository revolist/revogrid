<p align="center">
  <a href="https://rv-grid.com">
    <img src="./assets/logo.svg" alt="RevoGrid Data Grid" height="92" />
  </a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@revolist/revogrid"><img src="https://img.shields.io/npm/v/@revolist/revogrid" alt="Latest Version on NPM"/></a>
  <a href="./LICENSE"><img src="https://img.shields.io/npm/l/@revolist/revogrid" alt="Software License"/></a>
  <a href="https://www.npmjs.com/package/@revolist/revogrid"><img src="https://img.shields.io/npm/dm/@revolist/revogrid" alt="NPM downloads per month"/></a>
  <img src="https://sonarcloud.io/api/project_badges/measure?project=revolist_revogrid&metric=alert_status" alt="Sonar Quality Gate"/>
  <a href="https://github.com/revolist/revogrid/actions/workflows/unit.yml">
        <img src="https://github.com/revolist/revogrid/actions/workflows/unit.yml/badge.svg" alt="Workflow status badge" loading="lazy" height="20">
  </a>
  <a href="https://github.com/revolist/revogrid/actions/workflows/e2e.yml">
        <img src="https://github.com/revolist/revogrid/actions/workflows/e2e.yml/badge.svg" alt="Workflow status badge" loading="lazy" height="20">
  </a>
</p>

# RevoGrid

RevoGrid is an MIT-licensed JavaScript data grid for building editable tables. Paste a range from Excel, pin the columns you need, and scroll through large datasets. The grid virtualizes both rows and columns.

[**Try the free grid**](https://rv-grid.com/demo/project-portfolio?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=header_grid) · [Quick start](#installation) · [Docs](https://rv-grid.com/guide/) · [Framework guides](#framework) · [Core and Pro demos](#key-features) · [Pricing](https://rv-grid.com/pricing?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=header_pricing)

[![RevoGrid in the Material theme](./assets/material.jpg)](https://rv-grid.com/demo/project-portfolio?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=preview)

## Installation

Choose one command for your package manager.

| Package manager | Command |
| --- | --- |
| npm | `npm i @revolist/revogrid` |
| pnpm | `pnpm add @revolist/revogrid` |
| Yarn | `yarn add @revolist/revogrid` |
| Bun | `bun add @revolist/revogrid` |

## Basic Usage

In a project with a bundler such as Vite, add the grid to your HTML and give it a height.

```html
<revo-grid style="height: 240px"></revo-grid>
```

<a id="javascript-data-grid-simple-usage"></a>

### Connect your data

In your JavaScript entry file, register the web component and pass it an array of objects. Each column's `prop` matches a key in the data.

```js
import { defineCustomElements } from '@revolist/revogrid/loader';

await defineCustomElements(window);
const grid = document.querySelector('revo-grid');

grid.columns = [
  { prop: 'task', name: 'Task', size: 200 },
  { prop: 'owner', name: 'Owner', sortable: true },
  { prop: 'hours', name: 'Hours' },
];

grid.source = [
  { task: 'Review designs', owner: 'Sam', hours: 2 },
  { task: 'Build prototype', owner: 'Alex', hours: 6 },
  { task: 'Test keyboard input', owner: 'Jo', hours: 3 },
];
```

Click **Owner** to sort the rows. Double-click a task to edit it, then press **Enter** to save the change in the grid.

[Installation options](https://rv-grid.com/guide/installation) · [Grid documentation](https://rv-grid.com/guide/) · [AI coding assistants and MCP](https://rv-grid.com/guide/mcp)

## Framework

RevoGrid is a web component built with [Stencil](https://stenciljs.com/). Use `<revo-grid>` directly or follow a framework guide.

[React](https://rv-grid.com/guide/react/) · [Vue 3](https://rv-grid.com/guide/vue3/) · [Vue 2](https://rv-grid.com/guide/vue2/) · [Angular](https://rv-grid.com/guide/angular/) · [Svelte](https://rv-grid.com/guide/svelte/) · [Dash for Python](https://rv-grid.com/guide/dash/)

## Key Features

**Core is free for commercial use under the [MIT license](./LICENSE).** It includes cell editing, range selection, copy and paste, sorting, filtering, row grouping, pinned rows and columns, and CSV export.

| What you want to build | Live example | Edition |
| --- | --- | --- |
| Scroll through a large workforce dataset | [Grid at scale](https://rv-grid.com/demo/grid-at-scale?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=grid-at-scale) | Core |
| Narrow the visible rows with column filters | [Built-in filtering](https://rv-grid.com/guide/filters?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=core-filtering) | Core |
| Organize projects into collapsible groups | [Row grouping](https://rv-grid.com/demo/project-portfolio?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=project-portfolio) | Core |
| Browse records with parent and child relationships | [Tree data](https://rv-grid.com/demo/tree-data?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=tree-data) | Pro Lite or Advanced |
| Expand a row to inspect its details | [Master detail](https://rv-grid.com/demo/row-master?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=row-master) | Pro Lite or Advanced |
| Summarize records by dragging fields into rows and columns | [Pivot table](https://rv-grid.com/demo/pivot?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=pivot) | Pro Advanced |
| Plan tasks and dependencies on a timeline | [Gantt chart](https://rv-grid.com/demo/gantt?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=gantt) | Pro Advanced |
| Assign shifts across a team | [Scheduler](https://rv-grid.com/demo/event-scheduler?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=event-scheduler) | Pro Advanced |
| Move tasks between stages | [Kanban board](https://rv-grid.com/demo/kanban?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=kanban) | Pro Advanced |

## RevoGrid Pro Features

**Pro Lite** adds grid features such as advanced filtering, validation, conditional formatting, and Excel export. **Pro Advanced** includes Lite, the analytics and planning components above, priority support, and access to the Pro source code.

[**Start a 30-day Pro trial**](https://rv-grid.com/trial?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=pro_trial) · [Compare plans and pricing](https://rv-grid.com/pricing?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=pro_plans) · [Browse all demos](https://rv-grid.com/demo/?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=all_demos)

The trial uses separate evaluation packages. You can try them with your own data without a form or license key. The [trial guide](https://rv-grid.com/trial) explains how trial builds can affect performance and debugging.

## Grid reference

<details>
<summary>Grid features and configuration guides</summary>

- **High Performance**: Render 1M+ rows and millions of cells with no hard row limit in the grid. Virtualization keeps the DOM focused on the visible viewport.

- **[Accessibility](ACCESSIBILITY.md)**: Keyboard navigation, screen-reader-oriented grid semantics and high-contrast themes. See the [integration guide](https://rv-grid.com/guide/wcag).

- **[RTL Support](https://rv-grid.com/guide/rtl)**: Comprehensive Right-to-Left language support for Arabic, Hebrew, Persian, and other RTL languages. Features automatic column reordering, proper text alignment, and layout adjustments for RTL interfaces.

- **[Keyboard Support](https://rv-grid.com/guide/defs#Keyboard)**:
  - Excel-like focus for efficient navigation and editing.
  - Seamless copy/paste from Excel, Google Sheets, or any other sheet format.


- **Lightweight**: Minimal initial bundle size. Can be imported with polyfills or as a module for modern browsers.

- **[Intelligent Virtual DOM](https://rv-grid.com/guide/overview#VNode-Reactive-DOM)**: Smart row recombination to minimize redraws.

- **[Virtual Scroll](https://rv-grid.com/guide/viewports)**: Handles large datasets without rendering every row or column into the DOM.

- **[Drag and Drop](https://rv-grid.com/guide/row/order)**: Drag and drop in [rows](https://rv-grid.com/guide/row/order) and [columns](https://rv-grid.com/guide/column/order).

- **[Sorting](https://rv-grid.com/guide/sorting)**: Multiple options, customizable per column, with advanced event handling.

- **[Filtering](https://rv-grid.com/guide/filters)**:
  - Predefined system filters.
  - Multi column filters.
  - Conditional filters.
  - Preserve existing collections.
  - Selection.
  - Slider.
  - Header filtering.
  - Custom filters to extend system filters with your own set.

  Blank filters preserve source-value identity and own-property presence. By default,
  `null`, owned `undefined`, exactly `""`, and missing own properties are blank;
  whitespace-only strings, `false`, `0`, `NaN`, arrays, and objects are not. The
  policy can be configured at grid level and overridden field-by-field per column
  with `blankSemantics`. Existing saved `empty` and `notEmpty` operator IDs remain
  compatible and are labeled “Is blank” and “Is not blank.”

  ```ts
  const filter = {
    blankSemantics: {
      whitespaceOnlyString: true,
      emptyArray: true,
      isBlank(value, context, fallbackResult) {
        return value === 'N/A' || fallbackResult;
      },
    },
  };

  const columns = [{
    prop: 'tags',
    filter: 'array',
    // Partial column policy; other fields inherit the grid policy.
    blankSemantics: { emptyArray: false },
  }];
  ```

  An inherited property counts as missing. A `cellParser` supplies the value for
  ordinary comparisons but does not replace the raw value used for blank checks.
  The callback receives the source value, row model, column, property, parsed
  value, own-property status, effective policy, and fallback result. “Is not
  blank” is the exact inverse of the resolved blank predicate. Typed operators
  remain strict; blank configuration never normalizes `false`, `0`, or arrays
  into another source value.

- **[Export](https://rv-grid.com/guide/export.plugin)**:
  - **[CSV](https://rv-grid.com/guide/export.plugin)**: Built-in file export for core RevoGrid data workflows.
  - **[PDF](https://rv-grid.com/guide/pdf-export)**: Browser-side PDF export with the lightweight [`@revolist/revogrid-pdf-export`](https://www.npmjs.com/package/@revolist/revogrid-pdf-export) plugin.
  - **[Excel (Pro)](https://rv-grid.com/guide/data-grid-export-excel)**: Workbook export for RevoGrid Pro with layout, styles, frozen panes, merged cells, and formulas.

- **Custom Sizes**: Define custom sizes for [columns](https://rv-grid.com/guide/column/#Column-Size) and [rows](https://rv-grid.com/guide/row/height). Automatic sizing based on content.

- **[Column Resizing](https://rv-grid.com/guide/column/resize)**: Adjust column widths.
- **[Row Resizing](https://rv-grid.com/guide/row/resize)**: Resize from row-header edges or enable full-row resize edges with optional height limits.
- **Auto Size Columns**: Intelligent column width adjustment that automatically adapts to content, ensuring optimal readability and layout efficiency.

- **Pinned rows and columns**:
  - [Columns](https://rv-grid.com/guide/column/pin) (define left or right).
  - [Rows](https://rv-grid.com/guide/row/pin) (define top or bottom).

- **Grouping**:
  - [Column grouping](https://rv-grid.com/guide/column/grouping) (nested headers).
  - Column grouping Drill Down: Collapse grouping columns to streamline your grid view, trimming away unnecessary columns and enhancing data organization. Perfect for focusing on the information that matters most, while keeping your workspace clean and efficient.
  - [Row grouping](https://rv-grid.com/guide/row/grouping) (nested rows).

- **Column Types**: [More details](https://rv-grid.com/guide/column/#Column-Formats)
  - [Text/String](https://rv-grid.com/guide/column/types#String) (default).
  - [Number](https://rv-grid.com/guide/column/types#Number).
  - [Select/Dropdown](https://rv-grid.com/guide/column/types#Select-Dropdown).
  - [Date](https://rv-grid.com/guide/column/types#Date).
  - Custom (create extended styles using any template).

- **Range Operations**:
  - [Selection](https://rv-grid.com/guide/defs#Range).
  - [Editing](https://rv-grid.com/guide/defs#Range-Autofill).

- **[Theme Packages](https://rv-grid.com/guide/theme)**:
  - Excel-like (default).
  - Material (compact, dark, or light).

- **[Extensibility](https://rv-grid.com/guide/jsx.template)**: Modern VNode features and tsx support for easy extension.

- **[Trimmed Rows](https://rv-grid.com/guide/row/#Trimmed-Rows)**: Hide rows on demand.

- **[Plugin System](https://rv-grid.com/guide/plugin/)**: Create custom plugins or extend existing ones easily.

- **Customizations**:
  - [Column header template](https://rv-grid.com/guide/column/header.template).
  - [Row header template](https://rv-grid.com/guide/row/headers).
  - [Cell properties](https://rv-grid.com/guide/cell/) (define custom properties for rendered cells).
  - [Cell template](https://rv-grid.com/guide/cell/renderer) (create your own cell views).
  - [Cell editor](https://rv-grid.com/guide/cell/editor) (use predefined or apply your own custom editors and cell types).

- **[AI Agents and MCP](https://rv-grid.com/guide/mcp)**: Connect Codex, Cursor, Claude Code, and VS Code to version-aware RevoGrid docs, examples, migrations, feature availability, and typed API context.

</details>

<details>
<summary>Pro plugins and components by use case</summary>

- **Advanced Data Structures**:
  - **Hierarchical Data View**: Display tree data with expandable rows, nested relationships, sorting, filtering, editing, and drag-and-drop friendly hierarchy handling.
  - **Row Transpose**: Flip records into a row-oriented view when users need to inspect one entity as a vertical form-like grid.

- **Headers, Columns, and Grid Structure**:
  - **Multi-Level Headers / Column Groups**: Build stacked, nested headers so related columns can sit under shared parent groups.
  - **Multi-Row Headers**: Render more than one header row for dense tables, grouped labels, or spreadsheet-like header layouts.
  - **Column Group Panel**: Let users drag columns into a grouping panel to create row groups interactively.
  - **Column Group Render Sync**: Keep grouped header rendering aligned during column moves, resizing, and virtualization updates.
  - **Column Move with Groups**: Move columns while preserving grouped header relationships and valid group boundaries.
  - **Column Collapse & Expand (Drill Down)**: Collapse grouped columns to focus on summary information, then expand when details are needed.
  - **Column Hide**: Hide and reveal columns to create focused views without mutating the underlying dataset.
  - **Column Add Popup**: Provide a UI flow for adding columns from available field definitions.
  - **Column Selection**: Select entire columns from the header for bulk operations, copying, formatting, or analysis.
  - **Column Stretch**: Distribute column widths to fill available grid space while respecting sizing constraints.
  - **Column Autosize**: Measure content and automatically adjust column widths for readability.
  - **Merge Cells**: Merge cells across rows and columns for grouped labels, reports, or spreadsheet-style layouts.
  - **Auto Merge / Same-Value Merge**: Automatically merge neighboring cells with matching values to reduce visual repetition.
  - **Sticky Cells and Rows**: Keep important rows, cells, totals, labels, or action areas visible while scrolling.
  - **Overlay Layers**: Push temporary UI layers above the grid for richer interactions without replacing the main grid.

- **Remote Data and Large Dataset Workflows**:
  - **Server Loading with Infinite Scroll**: Load remote data as users scroll, keeping memory and DOM usage controlled for large datasets.
  - **Infinite Scroll**: Support total-based or dynamic scrolling patterns where rows are fetched and released in chunks.
  - **Pagination**: Split large datasets into page-sized views with built-in navigation controls.
  - **Remote Pagination**: Keep page index, page size, total counts, and server-loaded rows synchronized with the grid.
  - **Server-Side Grouping**: Request grouped row blocks from a remote source, expand group paths on demand, and combine grouping with remote filtering, sorting, and export.

- **Data Management and Change Tracking**:
  - **Audit Trail History**: Record data-change history for traceability, review, and compliance-oriented workflows.
  - **History**: Track user edits and provide undo/redo controls for grid changes.
  - **History Controls**: Add ready-made UI controls for navigating undo and redo stacks.
  - **Range Apply Preview**: Preview copy, paste, or fill changes before applying them to target cells.
  - **Smart Auto Fill**: Fill ranges from an initial value, series, or pattern to speed repetitive data entry.
  - **Excel Export/Import**: Export and import Excel workbook formats including `xlsx`, `xlsm`, `xlsb`, and `xls`.
  - **Multi-Column Export Headers**: Preserve grouped and multi-level column headers when exporting structured grids.
  - **Clipboard with JSON**: Copy and paste structured JSON/object values while keeping control over parsing and rendering.

- **Selection and Range Operations**:
  - **Multi-Range Selection**: Work with multiple selected ranges for spreadsheet-style copy, edit, and interaction flows.
  - **Range Selection Limit**: Restrict selected ranges with configurable limits to protect performance and workflow rules.
  - **Row Checkbox Selection**: Select rows through checkbox controls with bulk selection and keyboard-friendly behavior.
  - **Row Advanced Drag and Drop**: Reorder rows with custom drag handles, multi-row behavior, and controlled drop handling.
  - **Row Expand**: Add expandable row affordances for detail views, children, or custom row content.
  - **Row Custom Heading**: Customize row header content for labels, actions, or contextual row information.

- **Filtering, Search, and Grouping**:
  - **Advanced Selection Filtering**: Filter with multi-condition selection controls for categorical data.
  - **Selection Filter Cascade**: Cascade filters so each choice narrows available values in dependent filters.
  - **Advanced Slider Filtering**: Filter numeric values with range sliders.
  - **Header Input Filtering**: Put filter inputs in the header area for fast per-column search.
  - **Date Filter**: Filter temporal data by date-specific conditions and ranges.
  - **Row Grouping Drag and Drop**: Drag fields into a panel to group rows dynamically.
  - **Grouping Aggregation**: Calculate grouped summaries such as sum, average, count, min, and max.
  - **Server-Side Group Aggregation**: Combine remote grouped data with aggregate values returned by the server.

- **Calculations and Formulas**:
  - **Formula Engine**: Add Excel-like formulas with cell references, dynamic calculations, and a broad function set.
  - **Formula Bar**: Give users a dedicated place to inspect and edit formulas.
  - **Formula Name Manager**: Define reusable named references for formulas.
  - **Formula Dependency Highlighting**: Highlight related cells so users can understand formula inputs and outputs.
  - **Summary Header**: Render calculated summary values in header-level UI.

- **Data Visualization and Cell Rendering**:
  - **Charts in Cells**: Render compact visuals such as progress lines, progress lines with values, sparklines, bar charts, timelines, rating stars, badges, change indicators, thumbs, and pie charts.
  - **Heat and Cold Maps**: Color-code values with gradients and legends so users can compare magnitude quickly.
  - **Conditional Formatting**: Apply styling rules based on cell values, row data, or custom logic.
  - **Multi-Cell Formatting**: Choose different renderers or editors inside the same column based on row-level conditions.
  - **Cell Flash**: Highlight recently changed values so live updates are easy to spot.
  - **Avatar, Badge, Progress, Rate, Link, and Chart Column Types**: Use ready-made renderers for common visual data patterns.
  - **Array Renderer**: Display array-like values inside cells with a purpose-built renderer.
  - **Buttons**: Add action buttons inside grid cells for row-level commands.

- **Editing and Data Entry**:
  - **Dynamic Form Editing**: Edit row data through a generated form with custom options and richer inputs.
  - **Full Row Editing**: Edit multiple columns in a row as one coordinated editing flow.
  - **Cell Checkbox Editors**: Use checkbox cells that act as both renderer and editor.
  - **Cell Slider Editor**: Edit bounded numeric values with an inline slider.
  - **Cell Counter Editor**: Adjust numeric values with plus/minus controls and configurable steps.
  - **Textarea Editor**: Edit longer text values without leaving the grid.
  - **Dropdown Editor**: Edit values through a dropdown or custom popup.
  - **Timeline Editor**: Edit date ranges and timeline-like values with visual controls.
  - **Cell Validation**: Highlight invalid cells and block or guide invalid edits with custom rules.
  - **Input Validation**: Validate editor input before it is committed to the grid.

- **User Interaction and UX**:
  - **Context Menus**: Build menus for cells, rows, columns, and headers with actions such as cut, copy, paste, insert, delete, and custom commands.
  - **Tooltips**: Show contextual information on hover for cells or custom grid elements.
  - **Next Line Focus (WCAG)**: Move focus automatically to the next row during data entry workflows.
  - **WCAG Helpers**: Improve keyboard and screen-reader-oriented grid workflows.
  - **Cell Focus Helpers**: Extend focus behavior for custom editing and navigation scenarios.
  - **Info Panel**: Show contextual status or helper information around grid interactions.
  - **Loader**: Display loading state while remote data, exports, or long-running operations are in progress.

- **Development and Integration**:
  - **Event Manager**: Coordinate grid events through one managed layer for easier customization and cleanup.
  - **Observable Props**: React to property changes and synchronize plugin state with grid configuration.
  - **Plugin Dependencies**: Declare and resolve plugin relationships when features need to work together.
  - **Dimension Animation**: Animate row and column dimension changes for smoother layout transitions.
  - **Dropdown Infrastructure**: Reuse popup/dropdown services for custom editors and plugin UI.
  - **Grid Presets and Utilities**: Compose reusable grid configurations, helper functions, and shared plugin behavior.

- **Enterprise Analytics and Planning**:
  - **Pivot Table**: Build multidimensional analytics with dynamic row, column, and value dimensions; built-in and custom aggregations; hierarchical rows; generated column groups; flat headers; grand totals and subtotals; values-on-rows layouts; row and column drill-down; grouped aggregate values; drag-and-drop configuration; compact field panel; server-side engine/store contracts; remote sorting and filtering; drilldown contracts; field registry validation; cache keys; serializable errors; and state save/load.
  - **Pivot Configurator**: Give users a drag-and-drop UI for choosing Pivot rows, columns, values, filters, and field layout.
  - **Gantt & Scheduling**: Plan projects with task, dependency, calendar, resource, assignment, and baseline models; summary tasks and milestones; WBS hierarchy; automatic scheduling; working calendars and holidays; constrained scheduling; dependency validation; FS, SS, FF, and SF dependencies with lead/lag; critical path and slack; baselines; resource filtering; task move, resize, create, and progress controls; indent/outdent; timeline zoom; highlighted ranges; non-working time shading; labels; and custom markers.
  - **Gantt Toolbar**: Provide ready-made timeline navigation, baseline, critical path, and export actions for Gantt views.
  - **Gantt Task Editor Dialog**: Edit task fields, dependencies, resources, and scheduling details in a structured dialog.

- **Advanced Support**:
  - **AI Agent Support**: Use Pro AI tooling to generate plugins, renderers, templates, and grid configurations.
  - **RevoGrid MCP - AI-Native Grid Intelligence**: Connect AI coding tools to version-aware docs, examples, migrations, feature resolution, and typed API context.
  - **Support via GitHub**: Get engineering support through GitHub-based workflows.
  - **Support via Email**: Get direct support for Pro and enterprise implementation questions.

</details>

### Custom cell template

Use a [cell template](https://rv-grid.com/guide/cell/renderer) to change how a value appears while keeping the underlying data intact. Replace the Hours column in the example above with this definition.

```js
{
  prop: 'hours',
  name: 'Hours',
  cellTemplate(h, { value }) {
    return h('span', {}, `${value} h`);
  },
}
```

## Browser Support

RevoGrid supports the latest versions of Chrome, Firefox, Safari, Opera, and Edge.

## Versions

[Migration guide](https://rv-grid.com/guide/migration) · [Releases](https://github.com/revolist/revogrid/releases) · [Roadmap](https://github.com/users/revolist/projects/3)

<details>
<summary>Changes in versions 2 through 4</summary>

- **2.0+**: Introduced the plugin system, grouping, sorting, and filtering.
- **3.0+**: Breaking changes introduced:
    -   Removed the redundant viewport component.
    -   Renamed classes to support Bootstrap and other libraries:
        -   `row` -> `rgRow`
        -   `col` -> `rgCol`
        -   `data-cell` -> `rgCell`
        -   `data-header-cell` -> `rgHeaderCell`
    -   Migrated all method names to lowercase to align with modern event naming conventions. For example, `afterEdit` is now `afteredit`. Check the API for details.
    -   Added support for pure ESM modules to enable the use of the grid in all modern frontend tooling like Vite, Parcel, etc. You can now import custom elements without lazy loading. Note that you are responsible for polyfills.


- **4.0+**: Breaking changes introduced. See the [migration guide](https://rv-grid.com/guide/migration).

-   Redesigned type support:
        - Removed deprecated namespaces:
            - **Before**: `RevoGrid.ColumnRegular`
            - **Now**: `ColumnRegular`;
        - Improved type import:
            - **Before**: `import { RevoGrid } from '@revolist/revogrid/dist/types/interfaces'`
            - **Now**: `import { ColumnRegular } from '@revolist/revogrid'`.
        - Changed viewport type names everywhere. For example, before: `rowDefinitions: [{ type: "row", index: 0, size: 145 }]`, after: `rowDefinitions: [{ type: "rgRow", index: 0, size: 145 }]`.
    -   Updated [event](https://rv-grid.com/guide/api/revoGrid.html#Events) naming convention. Review your [event](https://rv-grid.com/guide/api/revoGrid.html#Events) usage. [Event names](https://rv-grid.com/guide/api/revoGrid.html#Events) are all lowercase now and are aligned with modern event naming conventions. For example, `afterEdit` -> `afteredit`.
    - Multiple event breaking changes introduced: beforerowrender now returns `BeforeRowRenderEvent`. Check all events for details.

-   **Major improvements**:
    -   Rethought the entire framework approach. Introduced Pro version with advance support and pro features.
    -   Introduced slot support.
    -   Updated scrolling system for better mobile support.
    -   Advance template support. Introduced `additionalData` for templates and editors. `Prop` gives access to parent/root app context.
    -   Redesigned the documentation.
    -   Fixed major issues and significantly improved overall performance, making the grid multiple time faster.
    -   Enhanced plugin support - now with full access to grid providers.
    -   Updated documentation.
    -   Provided full framework support and native render for  Angular, React, Svelte and Vue.

</details>

## Our Sponsors

We would like to extend our heartfelt gratitude to our sponsors for their generous support. Their contributions help us maintain and develop RevoGrid.

[![Altruistiq](https://cdn.prod.website-files.com/62cd69e08130a1a33f5ef900/6310b4d500e971695db5e9c3_615b5db69ce8931a276e5ed2_Social_Icons_AQ_3_32x32.png)](https://altruistiq.com)


### Become a Sponsor

If you or your company would like to support the ongoing development of RevoGrid, please consider [![Sponsor Us](https://img.shields.io/badge/Sponsor%20Us-%F0%9F%92%96-brightgreen)](https://opencollective.com/revogrid) or use a [Pro version](https://rv-grid.com/pro/). Your support will help us continue to improve the project and provide the best possible tool for the community.

Thank you for supporting RevoGrid! 🙏


## Testing

[![Unit Tests](https://github.com/revolist/revogrid/actions/workflows/unit.yml/badge.svg?branch=main)](https://github.com/revolist/revogrid/actions/workflows/unit.yml)
[![E2E Tests](https://github.com/revolist/revogrid/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/revolist/revogrid/actions/workflows/e2e.yml)

RevoGrid is thoroughly tested to ensure reliability and stability.

| Suite | Command | Scope |
|---|---|---|
| Unit | `npm run test` | Services, utilities, pure logic |
| E2E (Playwright) | `npm run test:e2e` | Real browser rendering & interaction |

### E2E Tests

End-to-end tests use [@stencil/playwright](https://www.npmjs.com/package/@stencil/playwright) to run `<revo-grid>` in a real Chromium browser. The dev server starts automatically when you run:

```bash
npm run test:e2e
```

Test files live in `e2e/` and share helpers from `e2e/helpers.ts`:

### Local startup troubleshooting

For targeted local work, confirm a new or changed test is discoverable before starting the dev server:

```bash
./node_modules/.bin/playwright test e2e/pinning.spec.ts --grep "test name" --list
```

Then run a non-watch Stencil build to catch compile errors without invoking the Playwright web-server lifecycle:

```bash
./node_modules/.bin/stencil build --dev --serve --no-open
```

If Playwright fails before any tests run with a Stencil dev-server startup error such as `ERR_SOCKET_BAD_PORT` and port `65536`, treat it as an environment/startup issue rather than an e2e assertion failure. Check `node -v` and whether another local server is already using `localhost:3333`, then retry only after changing that environment state.


## Contributing

Bug reports, documentation, tests, and code contributions are welcome. See the [contributing guide](https://github.com/revolist/revogrid/blob/main/CONTRIBUTING.md) for local setup, testing, and pull request guidance.

Please follow our [Code of Conduct](https://github.com/revolist/revogrid/blob/main/CODE_OF_CONDUCT.md). Report security vulnerabilities privately using the [security policy](https://github.com/revolist/revogrid/blob/main/SECURITY.md).


## License

RevoGrid Core is available under the [MIT license](./LICENSE). RevoGrid Pro packages are licensed separately.

---
