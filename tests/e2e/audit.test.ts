import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Comparison } from '../../src/compare.js';
import type { Report } from '../../src/report/model.js';
import { run, type Io } from '../../src/run.js';
import { startFixture, type FixtureServer } from '../fixtures/server.js';

let fixture: FixtureServer;
let dir: string;

beforeAll(async () => {
  fixture = await startFixture();
  dir = await mkdtemp(path.join(tmpdir(), 'shopperf-e2e-'));
});
afterAll(() => fixture.close());

const io = (): Io & { output: string[] } => {
  const output: string[] = [];
  const env = { SHOPPERF_CHROME_FLAGS: process.env['SHOPPERF_CHROME_FLAGS'] };
  return { out: (text) => output.push(text), err: (text) => process.stderr.write(text), color: false, env, output };
};
const json = async <T>(file: string) => JSON.parse(await readFile(path.join(dir, file), 'utf8')) as T;

describe('shopperf against a local storefront (real Lighthouse and Chromium)', () => {
  it('measures the slow page, finds the causes and fails the budget', async () => {
    const budget = path.join(import.meta.dirname, '..', 'fixtures', 'budget.json');
    const target = io();
    const code = await run(
      [
        'audit',
        `${fixture.origin}/before`,
        '--runs',
        '1',
        '--budget',
        budget,
        '--json',
        path.join(dir, 'before.json'),
        '--html',
        path.join(dir, 'before.html'),
      ],
      target,
    );
    expect(code).toBe(1);
    const report = await json<Report>('before.json');
    const page = report.pages[0];
    expect(page?.lab.metrics.lcp.median).toBeGreaterThan(4000);
    expect(page?.diagnostics.shopify).toBe(true);
    expect(page?.diagnostics.lcpIssues).toContain('LCP resources shouldn’t use loading=lazy');
    expect(page?.diagnostics.renderBlocking.some((item) => item.category === 'third-party')).toBe(true);
    expect(page?.diagnostics.unsizedImages).toHaveLength(1);
    expect(page?.diagnostics.lcpElement?.selector).toMatch(/img/);
    expect(page?.diagnostics.lcpPhases.map((phase) => phase.label)).toHaveLength(4);
    expect(page?.diagnostics.thirdParties.length).toBeGreaterThan(0);
    expect(page?.diagnostics.layoutShifts.length).toBeGreaterThan(0);
    expect(page?.diagnostics.opportunities.length).toBeGreaterThan(0);
    expect(page?.diagnostics.requests.some((group) => group.category === 'theme')).toBe(true);
    expect(page?.budget.find((check) => check.metric === 'lcp')?.passed).toBe(false);
    expect(await readFile(path.join(dir, 'before.html'), 'utf8')).toContain('Storefront performance report');
  });

  it('measures the fixed page and reports the improvement', async () => {
    expect(
      await run(
        ['audit', `${fixture.origin}/after`, '--runs', '1', '--json', path.join(dir, 'after.json'), '-q'],
        io(),
      ),
    ).toBe(0);
    const target = io();
    expect(
      await run(
        [
          'compare',
          path.join(dir, 'before.json'),
          path.join(dir, 'after.json'),
          '--json',
          path.join(dir, 'compare.json'),
          '--fail-on-regression',
        ],
        target,
      ),
    ).toBe(0);
    const comparison = await json<Comparison>('compare.json');
    const lcp = comparison.pages[0]?.metrics.find((metric) => metric.metric === 'lcp');
    expect(lcp?.verdict).toBe('improved');
    expect(comparison.regressions).toBe(0);
    expect(target.output.join('\n')).toContain('No regressions beyond noise.');
  });

  it('keeps the other pages when one cannot be audited, and exits 2', async () => {
    const code = await run(
      [
        'audit',
        'http://127.0.0.1:1/',
        `${fixture.origin}/after`,
        '--runs',
        '1',
        '--json',
        path.join(dir, 'partial.json'),
        '-q',
      ],
      io(),
    );
    expect(code).toBe(2);
    const report = await json<Report>('partial.json');
    expect(report.pages.map((page) => page.url)).toEqual([`${fixture.origin}/after`]);
    expect(report.failures[0]?.url).toBe('http://127.0.0.1:1/');
  });

  it('measures the desktop preset', async () => {
    expect(
      await run(
        [
          'audit',
          `${fixture.origin}/after`,
          '--runs',
          '1',
          '--device',
          'desktop',
          '--json',
          path.join(dir, 'desktop.json'),
          '-q',
        ],
        io(),
      ),
    ).toBe(0);
    const report = await json<Report>('desktop.json');
    expect(report.device).toBe('desktop');
    expect(report.pages[0]?.lab.throttling.cpuSlowdownMultiplier).toBe(1);
  });
});
