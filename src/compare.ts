import { FIELD_IDS, FIELD_METRICS, LAB_IDS, LAB_METRICS, type FieldMetricId, type LabMetricId } from './metrics.js';
import type { PageReport, Report } from './report/model.js';

export type Verdict = 'improved' | 'regressed' | 'unchanged' | 'unknown';

/**
 * The smallest change treated as real. Lighthouse runs of the same page vary; below these, a
 * difference is more likely noise than an effect of the change.
 */
export const MIN_EFFECT: Record<LabMetricId, number> = { score: 0.03, lcp: 150, cls: 0.02, tbt: 50, fcp: 100, si: 200 };

/** A change must also exceed this many robust standard deviations (1.4826 × MAD) of the noisier side. */
export const NOISE_FACTOR = 2;

const EPSILON = 1e-9;

export type MetricComparison = {
  metric: LabMetricId;
  label: string;
  before: number | null;
  after: number | null;
  delta: number | null;
  deltaPercent: number | null;
  verdict: Verdict;
};

export type FieldComparison = {
  metric: FieldMetricId;
  label: string;
  before: number | null;
  after: number | null;
  /** `origin` when CrUX had no data for the URL; then the value describes the whole site, not this page. */
  beforeScope: 'url' | 'origin' | null;
  afterScope: 'url' | 'origin' | null;
};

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
  spreadUsable: boolean,
): MetricComparison {
  const definition = LAB_METRICS[id];
  const a = before.lab.metrics[id];
  const b = after.lab.metrics[id];
  const base = { metric: id, label: definition.label };
  if (a.median === null || b.median === null) {
    return { ...base, before: a.median, after: b.median, delta: null, deltaPercent: null, verdict: 'unknown' };
  }
  const delta = b.median - a.median;
  const better = definition.higherIsBetter ? delta > 0 : delta < 0;
  const noise = 1.4826 * Math.max(a.mad ?? 0, b.mad ?? 0);
  const beyondEffect = Math.abs(delta) >= MIN_EFFECT[id] - EPSILON;
  const beyondNoise = !spreadUsable || Math.abs(delta) > NOISE_FACTOR * noise + EPSILON;
  return {
    ...base,
    before: a.median,
    after: b.median,
    delta,
    deltaPercent: a.median === 0 ? null : (delta / a.median) * 100,
    verdict: beyondEffect && beyondNoise ? (better ? 'improved' : 'regressed') : 'unchanged',
  };
}

function field(page: PageReport, id: FieldMetricId): { value: number | null; scope: 'url' | 'origin' | null } {
  if (page.field.status !== 'ok') return { value: null, scope: null };
  return { value: page.field.data.metrics[id]?.p75 ?? null, scope: page.field.data.scope };
}

/**
 * Pairs pages by position. A metric is improved or regressed only when the median moved by at least
 * MIN_EFFECT and, with three or more runs on each side, by more than NOISE_FACTOR robust standard
 * deviations of the noisier side. This is a heuristic for pull requests, not a significance test.
 * Field data is shown side by side but never gets a verdict: it covers the previous 28 days.
 */
export function compareReports(before: Report, after: Report): Comparison {
  for (const [name, report] of [
    ['before', before],
    ['after', after],
  ] as const) {
    if (report.failures.length > 0) {
      throw new Error(
        `The ${name} report has pages that failed to audit (${report.failures.map((failure) => failure.url).join(', ')}); re-run it first`,
      );
    }
  }
  if (before.pages.length !== after.pages.length) {
    throw new Error(
      `Reports audit different numbers of pages (${String(before.pages.length)} and ${String(after.pages.length)}); compare reports of the same pages`,
    );
  }
  if (before.device !== after.device) {
    throw new Error(
      `Reports were measured on different devices (${before.device} and ${after.device}); their numbers are not comparable`,
    );
  }
  const first = (report: Report) => report.pages[0]?.lab;
  if (JSON.stringify(first(before)?.throttling) !== JSON.stringify(first(after)?.throttling)) {
    throw new Error('Reports were measured with different throttling settings; their numbers are not comparable');
  }

  const warnings: string[] = [];
  const pages = before.pages.map((page, index) => {
    const other = after.pages[index] as PageReport;
    const spreadUsable = page.lab.runs >= 3 && other.lab.runs >= 3;
    if (!spreadUsable && !warnings.some((warning) => warning.startsWith('Fewer than 3'))) {
      warnings.push(
        'Fewer than 3 runs on one side: verdicts use the minimum effect size only. Use --runs 5 for decisions.',
      );
    }
    if (page.lab.lighthouseVersion !== other.lab.lighthouseVersion && index === 0) {
      warnings.push(
        `Lighthouse version differs (${page.lab.lighthouseVersion} and ${other.lab.lighthouseVersion}); scoring may have changed.`,
      );
    }
    const pathOf = (url: string) => {
      try {
        return new URL(url).pathname;
      } catch {
        return url;
      }
    };
    if (pathOf(page.url) !== pathOf(other.url)) {
      warnings.push(
        `Page ${String(index + 1)} has different paths (${pathOf(page.url)} and ${pathOf(other.url)}); pages are paired by position.`,
      );
    }
    return {
      before: page.url,
      after: other.url,
      metrics: LAB_IDS.map((id) => compareMetric(id, page, other, spreadUsable)),
      field: FIELD_IDS.map((id) => {
        const a = field(page, id);
        const b = field(other, id);
        return {
          metric: id,
          label: FIELD_METRICS[id].label,
          before: a.value,
          after: b.value,
          beforeScope: a.scope,
          afterScope: b.scope,
        };
      }).filter((row) => row.before !== null || row.after !== null),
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
