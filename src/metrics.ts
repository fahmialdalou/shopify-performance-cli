export type Rating = 'good' | 'needs-improvement' | 'poor' | 'unknown';

export type LabMetricId = 'score' | 'lcp' | 'cls' | 'tbt' | 'fcp' | 'si';
export type FieldMetricId = 'lcp' | 'inp' | 'cls' | 'fcp' | 'ttfb';

export type MetricDefinition = {
  label: string;
  unit: 'ms' | 'unitless' | 'score';
  /** Values at or below `good` are good, above `poor` are poor. For the score, higher is better. */
  good: number;
  poor: number;
  higherIsBetter?: boolean;
};

/**
 * Lab ratings use Lighthouse 13's own scoring points for the device (a metric at `good` scores
 * 0.9, at `poor` 0.5), so a rating never contradicts the score next to it. On mobile these equal
 * the Core Web Vitals thresholds for LCP and FCP.
 */
export const LAB_METRICS: Record<
  LabMetricId,
  MetricDefinition & { audit: string | null; desktop?: { good: number; poor: number } }
> = {
  score: { label: 'Performance score', unit: 'score', good: 0.9, poor: 0.5, higherIsBetter: true, audit: null },
  lcp: {
    label: 'Largest Contentful Paint',
    unit: 'ms',
    good: 2500,
    poor: 4000,
    desktop: { good: 1200, poor: 2400 },
    audit: 'largest-contentful-paint',
  },
  cls: { label: 'Cumulative Layout Shift', unit: 'unitless', good: 0.1, poor: 0.25, audit: 'cumulative-layout-shift' },
  tbt: {
    label: 'Total Blocking Time',
    unit: 'ms',
    good: 200,
    poor: 600,
    desktop: { good: 150, poor: 350 },
    audit: 'total-blocking-time',
  },
  fcp: {
    label: 'First Contentful Paint',
    unit: 'ms',
    good: 1800,
    poor: 3000,
    desktop: { good: 934, poor: 1600 },
    audit: 'first-contentful-paint',
  },
  si: {
    label: 'Speed Index',
    unit: 'ms',
    good: 3387,
    poor: 5800,
    desktop: { good: 1311, poor: 2300 },
    audit: 'speed-index',
  },
};

/** The lab definition with the thresholds Lighthouse uses for this device. */
export function labDefinition(id: LabMetricId, device: 'mobile' | 'desktop'): MetricDefinition {
  const definition = LAB_METRICS[id];
  return device === 'desktop' && definition.desktop ? { ...definition, ...definition.desktop } : definition;
}

export const FIELD_METRICS: Record<FieldMetricId, MetricDefinition & { crux: string }> = {
  lcp: { label: 'Largest Contentful Paint', unit: 'ms', good: 2500, poor: 4000, crux: 'largest_contentful_paint' },
  inp: { label: 'Interaction to Next Paint', unit: 'ms', good: 200, poor: 500, crux: 'interaction_to_next_paint' },
  cls: { label: 'Cumulative Layout Shift', unit: 'unitless', good: 0.1, poor: 0.25, crux: 'cumulative_layout_shift' },
  fcp: { label: 'First Contentful Paint', unit: 'ms', good: 1800, poor: 3000, crux: 'first_contentful_paint' },
  ttfb: { label: 'Time to First Byte', unit: 'ms', good: 800, poor: 1800, crux: 'experimental_time_to_first_byte' },
};

export const LAB_IDS = Object.keys(LAB_METRICS) as LabMetricId[];
export const FIELD_IDS = Object.keys(FIELD_METRICS) as FieldMetricId[];

export function rate(definition: MetricDefinition, value: number | null): Rating {
  if (value === null || !Number.isFinite(value)) return 'unknown';
  if (definition.higherIsBetter) {
    if (value >= definition.good) return 'good';
    return value >= definition.poor ? 'needs-improvement' : 'poor';
  }
  if (value <= definition.good) return 'good';
  return value <= definition.poor ? 'needs-improvement' : 'poor';
}

export function formatValue(definition: MetricDefinition, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'n/a';
  if (definition.unit === 'score') return String(Math.round(value * 100));
  if (definition.unit === 'unitless') return value.toFixed(3);
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${String(Math.round(value))} ms`;
}

/** Median absolute deviation: a spread that, unlike min–max, does not grow with the number of runs. */
export function mad(values: number[]): number {
  const center = median(values);
  return median(values.map((value) => Math.abs(value - center)));
}

export function median(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
