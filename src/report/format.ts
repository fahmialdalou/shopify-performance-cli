import type { LabSummary } from '../lab.js';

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

export const RATING_TEXT = { good: 'good', 'needs-improvement': 'needs improvement', poor: 'poor' } as const;
