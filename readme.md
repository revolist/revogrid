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
    <img src="https://github.com/revolist/revogrid/actions/workflows/unit.yml/badge.svg" alt="Unit tests" loading="lazy" height="20">
  </a>
  <a href="https://github.com/revolist/revogrid/actions/workflows/e2e.yml">
    <img src="https://github.com/revolist/revogrid/actions/workflows/e2e.yml/badge.svg" alt="End-to-end tests" loading="lazy" height="20">
  </a>
</p>

<h3 align="center">JavaScript data grid for large datasets</h3>

<p align="center">
  Edit cells, paste from Excel, and pin columns.<br />
  RevoGrid Core is open source under the <a href="./LICENSE">MIT license</a>.
</p>

<p align="center">
  <a href="https://rv-grid.com/demo/project-portfolio?utm_source=revogrid_readme&amp;utm_medium=referral&amp;utm_campaign=core_readme&amp;utm_content=header_grid"><strong>Try the free grid</strong></a> ·
  <a href="#ai-agent-skills">AI Agent Skills</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#framework-guides">Framework guides</a> ·
  <a href="https://rv-grid.com/guide/">Docs</a>
</p>

[![RevoGrid in the Material theme](./assets/material.jpg)](https://rv-grid.com/demo/project-portfolio?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=preview)

## Why RevoGrid?

- **Work with a million rows.** RevoGrid virtualizes both rows and columns, rendering just the visible area and a small buffer. [Try a large dataset](https://rv-grid.com/demo/grid-at-scale?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=grid-at-scale)
- **Edit a range at once.** Copy cells from Excel or Google Sheets, paste them into the grid, then drag to [fill adjacent cells](https://rv-grid.com/guide/defs#Range-autofill).
- **Keep context as you scroll.** [Pin columns](https://rv-grid.com/guide/column/pin) for identifiers, [pin rows](https://rv-grid.com/guide/row/pin) for totals, or [group rows](https://rv-grid.com/guide/row/grouping) by project.
- **Bring your own UI.** Use [cell templates](#custom-cell-template), [editors](https://rv-grid.com/guide/cell/editor), and [plugins](https://rv-grid.com/guide/plugin/) to adapt the grid to your application.

## AI Agent Skills

Use [RevoGrid Agent Skills](https://github.com/revolist/skills) with Claude Code, Codex, Cursor, GitHub Copilot, and other supported AI coding agents to inspect your project, build a grid, check plugin requirements, or plan an upgrade. Skills provide implementation workflows, examples, and verification guidance. The optional MCP server provides access to versioned API documentation and migration references.

```sh
npx skills add revolist/skills
```

**AI agent benchmark:** A reproducible study evaluated 48 submissions generated with Codex across three rounds on two RevoGrid Core 4.35.0 tasks: editing validation and CSV export. In the final round, Agent Skills, MCP, and the combined setup each passed 4/4 attempts, compared with 1/4 without additional resources. A pass required strict TypeScript, a production build, and browser behavior checks on the first attempt. Skill instructions were supplied explicitly and the tasks were close to existing Core skill examples. These results do not establish effectiveness across other agents, frameworks, or products.

[Choose a skill](https://rv-grid.com/guide/ai-agents/) · [Connect MCP](https://rv-grid.com/guide/mcp) · [Benchmark and reproducible evidence](https://github.com/revolist/revogrid-docs/blob/main/blog/revogrid-ai-agent-benchmark.md) · [LLM documentation](https://rv-grid.com/guide/ai-agents/llms)

<a id="framework"></a>

## Framework guides

RevoGrid is a web component built with [Stencil](https://stenciljs.com/). Use it directly in JavaScript or choose an integration.

[JavaScript](#quick-start) · [React](https://rv-grid.com/guide/react/) · [Vue 3](https://rv-grid.com/guide/vue3/) · [Vue 2](https://rv-grid.com/guide/vue2/) · [Angular](https://rv-grid.com/guide/angular/) · [Svelte](https://rv-grid.com/guide/svelte/) · [Dash for Python](https://rv-grid.com/guide/dash/)

<a id="installation"></a>

## Quick start

| Package manager | Command |
| --- | --- |
| npm | `npm i @revolist/revogrid` |
| pnpm | `pnpm add @revolist/revogrid` |
| Yarn | `yarn add @revolist/revogrid` |
| Bun | `bun add @revolist/revogrid` |

<a id="connect-your-data"></a>
<a id="basic-usage"></a>
<a id="javascript-data-grid-simple-usage"></a>

### Create an editable grid

In a vanilla JavaScript project using a bundler such as Vite, add the grid to `index.html` and give it a height.

```html
<revo-grid style="height: 240px"></revo-grid>
```

In your JavaScript entry file, register the component and supply the columns and rows. Each column's `prop` matches a key in the row data.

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

Click **Owner** to sort by name. Double-click **Build prototype**, change the text, and press **Enter**. The edit updates the row in memory.

### Custom cell template

To display `6 h` while keeping the value `6` in your data, replace the **Hours** column in `grid.columns` with this [cell template](https://rv-grid.com/guide/cell/renderer).

```js
{
  prop: 'hours',
  name: 'Hours',
  cellTemplate(h, { value }) {
    return h('span', {}, `${value} h`);
  },
}
```

<a id="key-features"></a>

## Examples

| What you want to build | Demo or guide | Edition |
| --- | --- | --- |
| Scroll through a large workforce dataset | [Grid at scale](https://rv-grid.com/demo/grid-at-scale?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=grid-at-scale) | Core |
| Narrow the visible rows with column filters | [Built-in filtering](https://rv-grid.com/guide/filters?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=core-filtering) | Core |
| Organize projects into collapsible groups | [Row grouping](https://rv-grid.com/demo/project-portfolio?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=project-portfolio) | Core |
| Browse records with parent and child relationships | [Tree data](https://rv-grid.com/demo/tree-data?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=tree-data) | Pro Lite and above |
| Expand a row to inspect its details | [Master detail](https://rv-grid.com/demo/row-master?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=row-master) | Pro Lite and above |
| Summarize records by dragging fields into rows and columns | [Pivot table](https://rv-grid.com/demo/pivot?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=pivot) | Pro Advanced |
| Plan tasks and dependencies on a timeline | [Gantt chart](https://rv-grid.com/demo/gantt?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=gantt) | Pro Advanced |
| Assign shifts across a team | [Scheduler](https://rv-grid.com/demo/event-scheduler?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=event-scheduler) | Pro Advanced |
| Move tasks between stages | [Kanban board](https://rv-grid.com/demo/kanban?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=kanban) | Pro Advanced |

<a id="revogrid-pro-features"></a>

## Core and Pro

| Edition | What's included |
| --- | --- |
| **Core** | Free for commercial use under the [MIT license](./LICENSE). Includes editing, range selection, sorting, filtering, row grouping, nested column headers, and [CSV export](https://rv-grid.com/guide/export.plugin). |
| **Pro Lite** | Everything in Core plus selection and slider filters, header inputs, collapsible column groups, validation, conditional formatting, and [Excel export](https://rv-grid.com/guide/data-grid-export-excel). |
| **Pro Advanced** | Everything in Lite plus Pivot, Gantt, Scheduler, Kanban, priority support, and access to the Pro source code. |

[**Start a 30-day Pro trial**](https://rv-grid.com/trial?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=pro_trial) · [Compare plans and pricing](https://rv-grid.com/pricing?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=pro_plans) · [Browse all demos](https://rv-grid.com/demo/?utm_source=revogrid_readme&utm_medium=referral&utm_campaign=core_readme&utm_content=all_demos)

The [trial guide](https://rv-grid.com/trial) explains how to run the evaluation packages with your own data and how trial builds affect performance and debugging.

<a id="grid-reference"></a>

## Documentation

- **Getting started** · [Installation options](https://rv-grid.com/guide/installation) · [Grid API](https://rv-grid.com/guide/api/revoGrid) · [Events](https://rv-grid.com/guide/api/revoGrid#Events)
- **Data** · [Column types](https://rv-grid.com/guide/column/types) · [Sorting](https://rv-grid.com/guide/sorting) · [Filtering and blank values](https://rv-grid.com/guide/filters) · [PDF export plugin](https://rv-grid.com/guide/pdf-export)
- **Layout** · [Themes](https://rv-grid.com/guide/theme) · [Column sizing](https://rv-grid.com/guide/column/#Column-Size) · [Row height](https://rv-grid.com/guide/row/height) · [Virtual scrolling](https://rv-grid.com/guide/viewports)
- **Accessibility** · [Keyboard navigation](https://rv-grid.com/guide/defs#Keyboard-support) · [Accessibility guide](./ACCESSIBILITY.md) · [Right-to-left layouts](https://rv-grid.com/guide/rtl)
- **AI coding assistants** · [Connect your editor to the RevoGrid MCP server](https://rv-grid.com/guide/mcp) for version-specific examples and API definitions.

<a id="browser-support"></a>

RevoGrid supports the latest versions of Chrome, Firefox, Safari, Opera, and Edge.

<a id="versions"></a>

[Migration guide](https://rv-grid.com/guide/migration) · [Releases](https://github.com/revolist/revogrid/releases) · [Roadmap](https://github.com/users/revolist/projects/3)

<a id="testing"></a>

## Contributing

Bug reports, documentation, tests, and code contributions are welcome. See the [contributing guide](./CONTRIBUTING.md) for local setup, testing, and pull request guidance.

Please follow our [Code of Conduct](./CODE_OF_CONDUCT.md). Report security vulnerabilities privately using the [security policy](./SECURITY.md).

<a id="our-sponsors"></a>

## Sponsors

[![Altruistiq](https://cdn.prod.website-files.com/62cd69e08130a1a33f5ef900/6310b4d500e971695db5e9c3_615b5db69ce8931a276e5ed2_Social_Icons_AQ_3_32x32.png)](https://altruistiq.com) Thank you to [Altruistiq](https://altruistiq.com) for supporting RevoGrid.

<a id="become-a-sponsor"></a>

[Become a sponsor on Open Collective](https://opencollective.com/revogrid)

## License

RevoGrid Core is available under the [MIT license](./LICENSE). RevoGrid Pro packages are licensed separately.
