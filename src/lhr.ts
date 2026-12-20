/**
 * The parts of a Lighthouse result (LHR) that shopperf reads. Lighthouse's own types are internal
 * and large; this narrow view keeps the rest of the code, and its tests, independent of them.
 */
export type LhrAudit = {
  id: string;
  title: string;
  score: number | null;
  scoreDisplayMode: string;
  numericValue?: number;
  displayValue?: string;
  metricSavings?: Record<string, number>;
  details?: { type: string; items?: unknown[]; headings?: unknown[] };
};

export type Lhr = {
  lighthouseVersion: string;
  requestedUrl?: string;
  finalDisplayedUrl: string;
  fetchTime: string;
  userAgent: string;
  runtimeError?: { code: string; message: string };
  runWarnings: string[];
  configSettings: {
    formFactor: 'mobile' | 'desktop';
    throttlingMethod: string;
    throttling: { rttMs: number; throughputKbps: number; cpuSlowdownMultiplier: number };
  };
  categories: { performance?: { score: number | null } };
  audits: Record<string, LhrAudit>;
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const items = (audit: LhrAudit | undefined): unknown[] => audit?.details?.items ?? [];
