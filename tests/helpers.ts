import { readFileSync } from 'node:fs';
import { diagnose } from '../src/diagnostics.js';
import { summarize } from '../src/lab.js';
import type { Lhr } from '../src/lhr.js';
import type { LabMetricId } from '../src/metrics.js';
import { SCHEMA_VERSION, type FieldStatus, type PageReport, type Report } from '../src/report/model.js';

export const lhrBefore = (): Lhr =>
  JSON.parse(readFileSync(new URL('fixtures/lhr-before.json', import.meta.url), 'utf8')) as Lhr;

/** A copy of the real result with chosen metric values, for building runs with known spread. */
export function lhrWith(values: Partial<Record<LabMetricId, number>>): Lhr {
  const lhr = lhrBefore();
  const audits: Record<string, string> = {
    lcp: 'largest-contentful-paint',
    cls: 'cumulative-layout-shift',
    tbt: 'total-blocking-time',
    fcp: 'first-contentful-paint',
    si: 'speed-index',
  };
  for (const [id, value] of Object.entries(values)) {
    if (id === 'score') lhr.categories.performance = { score: value };
    else {
      const audit = lhr.audits[audits[id] ?? ''];
      if (audit) audit.numericValue = value;
    }
  }
  return lhr;
}

export function page(
  runs: Lhr[],
  field: FieldStatus = { status: 'not-requested' },
  url = 'http://127.0.0.1:4600/before',
): PageReport {
  return {
    url,
    finalUrl: url,
    notices: [],
    lab: summarize(runs),
    field,
    diagnostics: diagnose(runs[0] as Lhr),
    budget: [],
  };
}

export function report(pages: PageReport[], device: Report['device'] = 'mobile'): Report {
  return {
    schemaVersion: SCHEMA_VERSION,
    tool: { name: 'shopperf', version: '0.1.0' },
    createdAt: '2026-12-20T12:00:00.000Z',
    device,
    pages,
    failures: [],
  };
}
