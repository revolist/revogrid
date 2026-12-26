# Grid interaction benchmark

Build the baseline and candidate from separate Core checkouts with the same Node, pnpm, lockfile, and browser versions. Run the benchmark from the candidate checkout after both production builds finish.

```sh
pnpm exec playwright install chromium
node scripts/benchmarks/grid-interactions.mjs \
  --baseline ../revogrid-baseline --candidate . \
  --profiles small,medium,large,enterprise,wide \
  --samples 5 --output /tmp/revogrid-interaction-benchmark.json
```

The runner serves each checkout's production `dist/revo-grid` JavaScript to a fresh Chromium context using local request interception. Use `--baseline-artifact` and `--candidate-artifact` to point at retained build outputs such as copies of the production `www/build` directories. The runner warms up each build for each profile and alternates their order across independent measured contexts. Start with `--profiles small` for a faster comparison.

| Profile | Rows | Logical columns |
| --- | ---: | ---: |
| Small | 1,000 | 20 |
| Medium | 10,000 | 50 |
| Large | 100,000 | 100 |
| Enterprise | 1,000,000 | 100 |
| Wide | 10,000 | 1,000 |

Each row contains an ID, an amount, and a region. Additional logical columns are empty rather than backed by an allocated dense matrix. Source generation and custom element registration precede the initial-render measurement. Source replacement includes assigning the new array and observing its first rendered cell, with data generation outside the timed interval.

Keyboard and pointer timings begin at native browser event delivery. Programmatic timings begin before the operation. Each sample verifies the expected focus, range, cell value, viewport, or editor state before recording its next two animation frames. These values include browser and automation observation latency. Scroll samples use real wheel events and require the expected target cell to enter the viewport. The programmatic jump targets the row 90% of the way through the dataset on a fresh page and grid. This keeps the distance proportional across profiles and exercises compressed scroll coordinates. In combined scenarios, the target could remain outside the viewport immediately after resize on both builds, even after the viewport store reported its new size. Returning to the top after a compressed jump also timed out in an enterprise baseline sample. The separate jump measurement covers the one-way operation; resize-to-jump and the compressed round trip need dedicated regressions.

The report contains environment details, input commits and artifact paths, individual samples, median, P95, and maximum. Mounted cell counts record the first rendered window. Chromium JS heap counts are taken after a requested collection before mount, with the grid loaded, and after teardown. Long tasks are counted through the browser's Performance Observer during the scenario. Bundle totals sum the loader bundle's JavaScript files before and after independently gzipping each file, including its lazy chunks. These counts do not represent the initial network transfer of a consumer application.

Use the raw sample spread when deciding whether timing or retained-heap differences justify an investigation. Deterministic viewport and selection operation counts run in the ordinary unit suite.
