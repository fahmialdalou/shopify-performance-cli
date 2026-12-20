import { FIELD_IDS, FIELD_METRICS, LAB_IDS, LAB_METRICS, type FieldMetricId, type LabMetricId } from './metrics.js';
import type { PageReport, Report } from './report/model.js';

export type Verdict = 'improved' | 'regressed' | 'unchanged';

/**
 * The smallest change treated as real. Lighthouse runs of the same page vary; below these, a
 * difference is more likely noise than an effect of the change.
 */
export const MIN_EFFECT: Record<LabMetricId, number> = { score: 0.03, lcp: 150, cls: 0.02, tbt: 50, fcp: 100, si: 200 };

export type MetricComparison = {
  metric: LabMetricId;
  label: string;
  before: number;
  after: number;
  delta: number;
  deltaPercent: number | null;
  verdict: Verdict;
};

export type FieldComparison = { metric: FieldMetricId; label: string; before: number | null; after: number | null };

export type PageComparison = {
  before: string;
  after: string;
  metrics: MetricComparison[];
  field: FieldComparison[];
};

export type Comparison = {
  device: Report['device'];
  pages: PageComparison[];
  warnings: string[];
  regressions: number;
};

function compareMetric(
  id: LabMetricId,
  before: PageReport,
  after: PageReport,
  rangesUsable: boolean,
): MetricComparison {
  const definition = LAB_METRICS[id];
  const a = before.lab.metrics[id];
  const b = after.lab.metrics[id];
  const delta = b.median - a.median;
  const better = definition.higherIsBetter ? delta > 0 : delta < 0;
  const overlap = b.min <= a.max && a.min <= b.max;
  const significant = Math.abs(delta) >= MIN_EFFECT[id] && (!rangesUsable || !overlap);
  return {
    metric: id,
    label: definition.label,
    before: a.median,
    after: b.median,
    delta,
    deltaPercent: a.median === 0 ? null : (delta / a.median) * 100,
    verdict: significant ? (better ? 'improved' : 'regressed') : 'unchanged',
  };
}

function fieldValue(page: PageReport, id: FieldMetricId): number | null {
  return page.field.status === 'ok' ? (page.field.data.metrics[id]?.p75 ?? null) : null;
}

/**
 * Pairs pages by position. A metric is improved or regressed only when the median moved by at least
 * MIN_EFFECT and, with three or more runs on each side, the before and after ranges do not overlap.
 * Field data is shown side by side but never gets a verdict: it covers the previous 28 days.
 */
export function compareReports(before: Report, after: Report): Comparison {
  if (before.pages.length !== after.pages.length) {
    throw new Error(
      `Reports audit different numbers of pages (${String(before.pages.length)} and ${String(after.pages.length)}); compare reports of the same pages`,
    );
  }
  const warnings: string[] = [];
  if (before.device !== after.device) warnings.push(`Device differs: ${before.device} before, ${after.device} after.`);
  const pages = before.pages.map((page, index) => {
    const other = after.pages[index] as PageReport;
    const rangesUsable = page.lab.runs >= 3 && other.lab.runs >= 3;
    if (!rangesUsable && index === 0) {
      warnings.push(
        'Fewer than 3 runs on one side: verdicts use the minimum effect size only. Use --runs 5 for decisions.',
      );
    }
    if (page.lab.lighthouseVersion !== other.lab.lighthouseVersion && index === 0) {
      warnings.push(
        `Lighthouse version differs (${page.lab.lighthouseVersion} and ${other.lab.lighthouseVersion}); scoring may have changed.`,
      );
    }
    if (JSON.stringify(page.lab.throttling) !== JSON.stringify(other.lab.throttling) && index === 0) {
      warnings.push('Throttling settings differ between the reports.');
    }
    return {
      before: page.url,
      after: other.url,
      metrics: LAB_IDS.map((id) => compareMetric(id, page, other, rangesUsable)),
      field: FIELD_IDS.map((id) => ({
        metric: id,
        label: FIELD_METRICS[id].label,
        before: fieldValue(page, id),
        after: fieldValue(other, id),
      })).filter((row) => row.before !== null || row.after !== null),
    };
  });
  return {
    device: after.device,
    pages,
    warnings,
    regressions: pages.reduce(
      (sum, page) => sum + page.metrics.filter((metric) => metric.verdict === 'regressed').length,
      0,
    ),
  };
}
