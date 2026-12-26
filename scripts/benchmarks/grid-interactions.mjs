import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { runJumpScenario, runScenarios } from './grid-scenarios.mjs';

const origin = 'http://revo-grid.test';
const viewport = { width: 1100, height: 720 };
const entry = 'revo-grid.esm.js';
const profiles = {
  small: { rows: 1_000, columns: 20 },
  medium: { rows: 10_000, columns: 50 },
  large: { rows: 100_000, columns: 100 },
  enterprise: { rows: 1_000_000, columns: 100 },
  wide: { rows: 10_000, columns: 1_000 },
};

const { values } = parseArgs({
  options: {
    baseline: { type: 'string' },
    candidate: { type: 'string' },
    'baseline-artifact': { type: 'string' },
    'candidate-artifact': { type: 'string' },
    profiles: { type: 'string', default: 'small' },
    samples: { type: 'string', default: '5' },
    output: { type: 'string' },
  },
});
const builds = ['baseline', 'candidate'];
if (builds.some((name) => !values[name])) {
  throw new Error('Provide --baseline and --candidate production build roots');
}
const sampleCount = Number(values.samples);
if (!Number.isSafeInteger(sampleCount) || sampleCount < 1) {
  throw new Error('--samples must be a positive integer');
}
const selectedProfiles = values.profiles.split(',');
for (const name of selectedProfiles) {
  if (!Object.hasOwn(profiles, name))
    throw new Error(`Unknown profile: ${name}`);
}

async function bundleSize(directory) {
  let bytes = 0;
  let gzipBytes = 0;
  for (const filename of await readdir(directory)) {
    if (!filename.endsWith('.js')) continue;
    const data = await readFile(join(directory, filename));
    bytes += data.length;
    gzipBytes += gzipSync(data).length;
  }
  return { bytes, gzipBytes };
}

async function serveBuild(page, artifact) {
  await page.route(`${origin}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') {
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8">
          <style>#host { width: 1000px; height: 520px } revo-grid { width: 100%; height: 100% }</style>
          <script type="module" src="/assets/${entry}"></script><div id="host"></div>`,
      });
    }
    const asset = /^\/assets\/([\w.-]+\.js)$/.exec(pathname);
    if (!asset) return route.abort();
    return route.fulfill({ path: join(artifact, asset[1]) });
  });
  await page.goto(origin);
  await page.waitForFunction(
    () => customElements.get('revo-grid') !== undefined,
  );
}

async function sample(browser, build, profile) {
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await serveBuild(page, build.artifact);
    const metrics = await runScenarios(page, profile);
    await page.close();
    const jumpPage = await context.newPage();
    jumpPage.setDefaultTimeout(10_000);
    await serveBuild(jumpPage, build.artifact);
    metrics.programmaticJumpMs = await runJumpScenario(jumpPage, profile);
    return metrics;
  } catch (error) {
    const shape = `${profile.rows} rows × ${profile.columns} columns`;
    throw new Error(`${build.root}: browser scenario failed for ${shape}`, {
      cause: error,
    });
  } finally {
    await context.close();
  }
}

function summarize(samples) {
  return Object.fromEntries(
    Object.keys(samples[0]).map((metric) => {
      const sorted = samples
        .map((result) => result[metric])
        .sort((a, b) => a - b);
      const upper = Math.floor(sorted.length / 2);
      const lower = Math.floor((sorted.length - 1) / 2);
      return [
        metric,
        {
          median: (sorted[lower] + sorted[upper]) / 2,
          p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
          max: sorted.at(-1),
        },
      ];
    }),
  );
}

const versions = await Promise.all(
  builds.map(async (name) => {
    const root = resolve(values[name]);
    const artifact = resolve(
      values[`${name}-artifact`] ?? join(root, 'dist/revo-grid'),
    );
    const git = (...args) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    return {
      root,
      artifact,
      commit: git('rev-parse', 'HEAD'),
      worktreeModified: Boolean(
        git('status', '--porcelain', '--untracked-files=no'),
      ),
      bundle: await bundleSize(artifact),
      profiles: {},
    };
  }),
);
const browser = await chromium.launch();
try {
  for (const name of selectedProfiles) {
    for (const version of versions) {
      await sample(browser, version, profiles[name]); // warm-up
      version.profiles[name] = { samples: [] };
    }
    for (let run = 0; run < sampleCount; run++) {
      const order = run % 2 === 0 ? versions : [...versions].reverse();
      for (const version of order) {
        const result = await sample(browser, version, profiles[name]);
        version.profiles[name].samples.push(result);
      }
    }
    for (const version of versions) {
      const results = version.profiles[name];
      results.summary = summarize(results.samples);
    }
  }
  const report = {
    environment: {
      browser: browser.version(),
      node: process.version,
      viewport,
      os: `${platform()} ${release()}`,
      arch: arch(),
      cpu: cpus()[0]?.model,
      logicalCpus: cpus().length,
      memoryBytes: totalmem(),
    },
    profiles: Object.fromEntries(
      selectedProfiles.map((name) => [name, profiles[name]]),
    ),
    baseline: versions[0],
    candidate: versions[1],
  };
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (values.output) await writeFile(values.output, json);
  else process.stdout.write(json);
} finally {
  await browser.close();
}
