import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test, type E2EPage } from '@stencil/playwright';
import {
  execute,
  injectFault,
  mountExploratoryGrid,
  verifyGrid,
  type Fault,
} from './helpers/exploratory/driver';
import { defaultSize, GridModel } from './helpers/exploratory/model';
import { reduceActions } from './helpers/exploratory/reduce';
import {
  corpus,
  generateActions,
  sequenceVersion,
  type Action,
} from './helpers/exploratory/sequence';

type Replay = {
  version: number;
  seed: number;
  actions: Action[];
  fault?: Fault;
  viewport?: { width: number; height: number } | null;
};

const replayPath = process.env.REVOGRID_QA_REPLAY;
const replay = replayPath
  ? (JSON.parse(readFileSync(replayPath, 'utf8')) as Replay)
  : undefined;
const seedInput = process.env.REVOGRID_QA_SEEDS;
const seeds = replay
  ? [replay.seed]
  : seedInput
    ? seedInput.split(',').map(Number)
    : corpus;
const faultInput = replay ? replay.fault : process.env.REVOGRID_QA_FAULT;
const fault =
  faultInput === 'wrong-record' || faultInput === 'stale-projection'
    ? faultInput
    : undefined;
const enabled = process.env.REVOGRID_QA === '1' || Boolean(replay);
const reduceReplay = process.env.REVOGRID_QA_REDUCE === '1';
const steps = Number(process.env.REVOGRID_QA_STEPS ?? 52);
if (
  enabled &&
  (seeds.length > 100 ||
    new Set(seeds).size !== seeds.length ||
    seeds.some(
      (seed) => !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff,
    ))
) {
  throw new Error('Use up to 100 unique unsigned 32-bit seeds');
}
if (
  enabled &&
  !replay &&
  (!Number.isInteger(steps) || steps < 25 || steps > 200)
) {
  throw new Error('REVOGRID_QA_STEPS must be an integer from 25 to 200');
}
if (
  replay &&
  (![1, sequenceVersion].includes(replay.version) ||
    replay.actions[0]?.kind !== 'mount' ||
    replay.actions.length > 200)
) {
  throw new Error('Unsupported exploratory replay');
}
if (enabled && faultInput && !fault) {
  throw new Error('Unknown exploratory fault');
}
if (reduceReplay && !replay) {
  throw new Error('REVOGRID_QA_REDUCE requires REVOGRID_QA_REPLAY');
}

function revision() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'unknown';
  }
}

function failureMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function failureSignature(error: unknown) {
  return failureMessage(error)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split(/\nCall log:[ \t]*\r?\n/i, 1)[0]
    .replace(/^Timeout:\s*\d+ms$/gm, '')
    .trim();
}

async function runSequence(
  page: E2EPage,
  actions: Action[],
  runStep: (
    index: number,
    action: Action,
    executeStep: () => Promise<void>,
  ) => Promise<void>,
) {
  let model = new GridModel();
  const browserErrors: string[] = [];
  const onPageError = (error: Error) => browserErrors.push(error.message);
  page.on('pageerror', onPageError);
  try {
    for (const [index, action] of actions.entries()) {
      await runStep(index, action, async () => {
        if (action.kind === 'mount') {
          model = new GridModel();
          await mountExploratoryGrid(page);
        } else {
          await execute(page, model, action);
          model.apply(action);
          await injectFault(page, model, action, fault);
        }
        await verifyGrid(page, model);
        if (browserErrors.length) {
          throw new Error(`Browser errors: ${browserErrors.join('\n')}`);
        }
      });
    }
  } finally {
    page.off('pageerror', onPageError);
  }
}

// Long sequences already attach their complete action list and failure screenshot.
// Retain the trace timeline without snapshotting the full grid on each browser call.
test.use({
  trace: { mode: 'retain-on-failure', screenshots: false, snapshots: false },
});
if (replay?.viewport) {
  test.use({ viewport: replay.viewport });
}

test.describe('Core exploratory sequences', () => {
  test.describe.configure({
    mode: 'parallel',
    retries: 0,
    timeout: reduceReplay ? 240_000 : 180_000,
  });
  if (enabled && !replay && !fault) {
    test('pastes from the latest focus after navigation or edit cancellation', async ({
      page,
    }) => {
      const actions: Action[] = [
        { kind: 'mount' },
        { kind: 'select', start: 7, end: 8 },
        { kind: 'focus', row: 0 },
        { kind: 'paste', values: ['focus-0', 'focus-1'] },
        { kind: 'focus', row: 3 },
        { kind: 'key', key: 'ArrowDown' },
        { kind: 'paste', row: 4, values: ['key-4', 'key-5'] },
        { kind: 'edit', row: 6, value: 'discarded draft', cancel: true },
        { kind: 'paste', values: ['cancel-6', 'cancel-7'] },
      ];
      await runSequence(page, actions, (_index, _action, executeStep) =>
        executeStep(),
      );
    });
  }

  for (const seed of enabled ? seeds : []) {
    test(`seed ${seed}`, async ({ page, browserName, browser }, testInfo) => {
      const actions = replay?.actions ?? generateActions(seed, steps);
      let step = 0;
      let failure: string | undefined;
      const transitions: Record<string, number> = {};
      try {
        await runSequence(page, actions, async (index, action, executeStep) => {
          step = index;
          await test.step(`${index} ${JSON.stringify(action)}`, executeStep);
          transitions[action.kind] = (transitions[action.kind] ?? 0) + 1;
        });
      } catch (error) {
        failure = failureMessage(error);
        if (reduceReplay && replay && step > 1) {
          const signature = failureSignature(error);
          const prefix = actions.slice(0, step + 1);
          const reduced = await test.step('Reduce failing replay', async () => {
            page.setDefaultTimeout(3000);
            return reduceActions(prefix, async (candidate) => {
              let candidateStep = 0;
              try {
                await runSequence(
                  page,
                  candidate,
                  async (index, _action, executeStep) => {
                    candidateStep = index;
                    await executeStep();
                  },
                );
              } catch (candidateError) {
                return (
                  candidateStep === candidate.length - 1 &&
                  failureSignature(candidateError) === signature
                );
              }
              return false;
            });
          });
          if (reduced.length < prefix.length) {
            await testInfo.attach('exploratory-reduced-replay', {
              contentType: 'application/json',
              body: JSON.stringify({ ...replay, actions: reduced }, null, 2),
            });
          }
        }
        throw error;
      } finally {
        await testInfo.attach('exploratory-replay', {
          contentType: 'application/json',
          body: JSON.stringify(
            {
              version: replay?.version ?? sequenceVersion,
              seed,
              actions: failure ? actions.slice(0, step + 1) : actions,
              fault,
              transitions,
              failure: failure ? { step, message: failure } : undefined,
              revision: revision(),
              browser: { name: browserName, version: browser.version() },
              viewport: page.viewportSize(),
              gridSize: defaultSize,
              workers: testInfo.config.workers,
            },
            null,
            2,
          ),
        });
      }
    });
  }
});
