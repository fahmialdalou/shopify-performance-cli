import { describe, expect, it } from 'vitest';
import { checkBudget, parseBudget } from '../src/budget.js';
import { compareReports } from '../src/compare.js';
import type { FieldStatus } from '../src/report/model.js';
import { lhrWith, page, report } from './helpers.js';

const LAB = { score: 0.85, lcp: 2600, cls: 0.05, tbt: 150, fcp: 1500, si: 2800 };

describe('budgets', () => {
  it('checks lab maxima, the score as a minimum, and leaves field limits without data unchecked', () => {
    const checks = checkBudget(
      parseBudget({ lab: { score: 0.9, lcp: 2500, cls: 0.1 }, field: { inp: 200 } }),
      LAB,
      null,
    );
    expect(checks.map((check) => [check.metric, check.passed])).toEqual([
      ['score', false],
      ['lcp', false],
      ['cls', true],
      ['inp', null],
    ]);
    expect(checkBudget({ field: { inp: 200 } }, LAB, { inp: 250 })[0]?.passed).toBe(false);
  });

  it('reports every problem in a budget file at once', () => {
    expect(() => parseBudget({ lab: { lcp: '2.5s', inp: 200 }, extra: {} })).toThrow(
      /lab\.lcp must be a non-negative number[\s\S]*Unknown lab metric "inp"[\s\S]*Unknown section "extra"/,
    );
    expect(() => parseBudget([])).toThrow('Budget must be a JSON object');
  });
});

describe('compareReports', () => {
  const runs = (lcps: number[], extra = {}) => lcps.map((lcp) => lhrWith({ lcp, ...extra }));

  it('calls a change real only beyond the minimum effect and outside the run ranges', () => {
    const before = report([page(runs([3000, 3100, 3200]))]);
    const clearlyBetter = report([page(runs([2400, 2450, 2500]))]);
    const overlapping = report([page(runs([2600, 2900, 3150]))]);
    const tiny = report([page(runs([3050, 3080, 3110]))]);
    const lcp = (after: typeof before) =>
      compareReports(before, after).pages[0]?.metrics.find((m) => m.metric === 'lcp');
    expect(lcp(clearlyBetter)).toMatchObject({ verdict: 'improved', delta: -650 });
    expect(lcp(overlapping)?.verdict).toBe('unchanged');
    expect(lcp(tiny)?.verdict).toBe('unchanged');
  });

  it('counts regressions and treats a higher score as better', () => {
    const before = report([page(runs([2000, 2000, 2000], { score: 0.95 }))]);
    const after = report([page(runs([3000, 3000, 3000], { score: 0.8 }))]);
    const comparison = compareReports(before, after);
    const verdicts = Object.fromEntries(comparison.pages[0]?.metrics.map((m) => [m.metric, m.verdict]) ?? []);
    expect(verdicts).toMatchObject({ lcp: 'regressed', score: 'regressed' });
    expect(comparison.regressions).toBe(2);
  });

  it('warns about single runs and mismatched devices, and refuses different page sets', () => {
    const one = report([page(runs([3000]))]);
    const comparison = compareReports(one, report([page(runs([2000]))], 'desktop'));
    expect(comparison.warnings.join(' ')).toMatch(/Device differs.*Fewer than 3 runs/);
    expect(comparison.pages[0]?.metrics.find((m) => m.metric === 'lcp')?.verdict).toBe('improved');
    expect(() => compareReports(one, report([]))).toThrow('different numbers of pages');
  });

  it('shows field data side by side without a verdict', () => {
    const field = (p75: number) =>
      ({
        status: 'ok',
        data: {
          source: 'crux',
          scope: 'url',
          key: 'https://shop.example/',
          formFactor: 'PHONE',
          collectionPeriod: { first: '2026-11-20', last: '2026-12-17' },
          metrics: { inp: { p75, rating: 'good', distribution: [0.8, 0.15, 0.05] } },
        },
      }) satisfies FieldStatus;
    const comparison = compareReports(
      report([page(runs([3000, 3000, 3000]), field(180))]),
      report([page(runs([3000, 3000, 3000]), field(240))]),
    );
    expect(comparison.pages[0]?.field).toEqual([
      { metric: 'inp', label: 'Interaction to Next Paint', before: 180, after: 240 },
    ]);
    expect(comparison.regressions).toBe(0);
  });
});
