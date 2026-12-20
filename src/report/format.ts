import type { MetricComparison } from '../compare.js';
import type { LabSummary } from '../lab.js';
import { formatValue, type MetricDefinition } from '../metrics.js';

export const formatBytes = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : bytes >= 1024
      ? `${String(Math.round(bytes / 1024))} KB`
      : `${String(Math.round(bytes))} B`;

export const formatMs = (ms: number): string =>
  ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${String(Math.round(ms))} ms`;

export function describeConditions(lab: LabSummary, device: string): string {
  const { throttling } = lab;
  const network =
    throttling.method === 'simulate'
      ? `simulated ${String(Math.round(throttling.rttMs))} ms RTT, ${(throttling.throughputKbps / 1024).toFixed(1)} Mbps, ${String(throttling.cpuSlowdownMultiplier)}× CPU slowdown`
      : `${throttling.method} throttling`;
  return `${device}, ${network}, median of ${String(lab.runs)} run${lab.runs === 1 ? '' : 's'}, Lighthouse ${lab.lighthouseVersion}`;
}

export function formatChange(definition: MetricDefinition, metric: MetricComparison): string {
  const { delta } = metric;
  if (delta === null) return 'n/a';
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '±';
  const size =
    definition.unit === 'score' ? String(Math.round(Math.abs(delta) * 100)) : formatValue(definition, Math.abs(delta));
  return sign + size;
}

export const VERDICT_TEXT = {
  improved: 'improved',
  regressed: 'regressed',
  unchanged: 'within noise',
  unknown: 'not measured',
} as const;

export const scopeNote = (scope: 'url' | 'origin' | null): string => (scope === 'origin' ? ' (origin)' : '');

export const RATING_TEXT = {
  good: 'good',
  'needs-improvement': 'needs improvement',
  poor: 'poor',
  unknown: 'not measured',
} as const;
