# Core exploratory QA

Run the fixed ten-seed corpus with the same Playwright server as the Core E2E suite.

```sh
CI=1 REVOGRID_QA=1 pnpm exec playwright test e2e/exploratory.spec.ts --workers=4
```

Set `REVOGRID_QA_SEEDS` to a comma-separated list of up to 100 unique unsigned
32-bit seeds for a bounded search. The regular E2E command excludes this opt-in
suite. Use **Run workflow** under
**Core Exploratory QA** with the optional seed list to run the same corpus in
GitHub Actions. The main Chromium pull request job runs three fixed seeds, and
pull requests touching the runner or its workflow also run the ten-seed corpus.
The weekly Monday 03:17 UTC run uses 32 consecutive seeds derived from the UTC
week, each with a budget of 80 actions. The job summary logs the exact list.
Run the logged seed list locally with the scheduled budget. Manual workflow
dispatch uses the default budget of 52 actions.

```sh
CI=1 REVOGRID_QA=1 REVOGRID_QA_STEPS=80 REVOGRID_QA_SEEDS="<logged seed list>" pnpm exec playwright test e2e/exploratory.spec.ts --workers=4
```

Use the original action-list attachment to replay a single failure.

Each generated seed runs a sequence on one mounted grid. The first actions cover
edit cancellation during source replacement, paste after trimming, and grouping
during an active resize. Subsequent actions vary sorting, filtering, grouping,
source replacement, edit and paste targets, pinning, scrolling, navigation, and
CSV export against the current grid state. The first group transition activates
the rendered button with Enter. Later group transitions use the renderer's
expansion event so the same sequence can reach groups outside the rendered
window. The final actions exercise pending
filter and source changes with 15,000 records. Set `REVOGRID_QA_STEPS` to an
integer from 25 to 200 to control the action budget. The default is 52.

The oracle calculates the expected projection from the fixture's record IDs,
sort order, and active rules. It checks every source record, including hidden
records, and checks the rendered record IDs and pinned row alignment. The test
also checks known focus transitions, bounded rendered rows, pinned source, CSV
output after export actions, and uncaught browser errors.

The JSON report and HTML report include an `exploratory-replay` attachment for
each executed seed. A failure attachment includes the executed prefix and the
failing action. Replay it with the same revision and browser.

```sh
CI=1 REVOGRID_QA_REPLAY=/absolute/path/to/exploratory-replay.json pnpm exec playwright test e2e/exploratory.spec.ts --workers=1
```

Action-list replays from version 1 remain supported. For a repeatable failure,
enable the reducer. It attempts to remove up to eight chunks and checks each
candidate in a fresh document. It attaches `exploratory-reduced-replay` when a
shorter sequence fails at the same final action with the same error signature.
The original attachment preserves the sequence and worker count for failures
sensitive to concurrent browser load.

```sh
REVOGRID_QA_REDUCE=1 REVOGRID_QA_REPLAY=/absolute/path/to/exploratory-replay.json pnpm exec playwright test e2e/exploratory.spec.ts --workers=1
```

Set `REVOGRID_QA_FAULT` to `wrong-record` or `stale-projection` to verify the
oracle in an isolated browser context. Those probes intentionally fail and
their replay attachments retain the injected fault.

## Triage a CI failure

1. Open the job summary and distinguish server startup from a failing seed.
   Download the Playwright report and execution evidence for the failing run.
2. Use the recorded revision and browser. Replay the attachment and compare the
   failing action, invariant, and affected record. If the failure only occurs
   with concurrent workers, repeat the original seed list and worker count.
3. For a confirmed Core defect, record the smallest verified failing sequence,
   attach the original evidence, and write a focused E2E regression covering the
   intended behavior.
