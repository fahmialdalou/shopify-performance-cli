import { access, constants } from 'node:fs/promises';
import { launch } from 'chrome-launcher';
import lighthouse, { desktopConfig } from 'lighthouse';
import { chromium } from 'playwright-core';
import type { Lhr } from './lhr.js';
import { LAB_IDS, LAB_METRICS, mad, median, type LabMetricId } from './metrics.js';

export type Device = 'mobile' | 'desktop';

/** `median`, `min`, `max` and `mad` are null when no run produced the metric. */
export type MetricSample = {
  median: number | null;
  min: number | null;
  max: number | null;
  mad: number | null;
  values: number[];
};

export type LabSummary = {
  runs: number;
  metrics: Record<LabMetricId, MetricSample>;
  lighthouseVersion: string;
  userAgent: string;
  throttling: { method: string; rttMs: number; throughputKbps: number; cpuSlowdownMultiplier: number };
  warnings: string[];
};

export type ChromeOptions = { chromePath?: string | undefined; chromeFlags?: string[] };

/** Chrome from `--chrome-path`, `CHROME_PATH`, or the Chromium that Playwright installed. */
export function resolveChromePath(explicit?: string): string {
  return explicit ?? process.env['CHROME_PATH'] ?? chromium.executablePath();
}

export async function withChrome<T>(options: ChromeOptions, use: (port: number) => Promise<T>): Promise<T> {
  const chromePath = resolveChromePath(options.chromePath);
  try {
    await access(chromePath, constants.X_OK);
  } catch {
    throw new Error(
      `No Chrome at ${chromePath}. Install Playwright's Chromium (pnpm exec playwright-core install chromium), or set --chrome-path or CHROME_PATH.`,
    );
  }
  const chrome = await launch({
    chromePath,
    chromeFlags: ['--headless=new', ...(options.chromeFlags ?? [])],
  });
  try {
    return await use(chrome.port);
  } finally {
    chrome.kill();
  }
}

export async function runLighthouse(url: string, port: number, device: Device): Promise<Lhr> {
  const result = await lighthouse(
    url,
    { port, onlyCategories: ['performance'], output: 'json', logLevel: 'error' },
    device === 'desktop' ? desktopConfig : undefined,
  );
  if (!result) throw new Error(`Lighthouse returned no result for ${url}`);
  const lhr = result.lhr as unknown as Lhr;
  if (lhr.runtimeError) throw new Error(`Lighthouse could not audit ${url}: ${lhr.runtimeError.message}`);
  return lhr;
}

export function metricValue(lhr: Lhr, id: LabMetricId): number {
  if (id === 'score') return lhr.categories.performance?.score ?? Number.NaN;
  const audit = LAB_METRICS[id].audit;
  return audit ? (lhr.audits[audit]?.numericValue ?? Number.NaN) : Number.NaN;
}

/** Per-metric median, min and max across runs. Medians of different metrics may come from different runs. */
export function summarize(runs: Lhr[]): LabSummary {
  const first = runs[0];
  if (!first) throw new Error('No Lighthouse runs to summarise');
  const metrics = Object.fromEntries(
    LAB_IDS.map((id) => {
      const values = runs.map((lhr) => metricValue(lhr, id)).filter((value) => Number.isFinite(value));
      const sample: MetricSample =
        values.length === 0
          ? { median: null, min: null, max: null, mad: null, values }
          : { median: median(values), min: Math.min(...values), max: Math.max(...values), mad: mad(values), values };
      return [id, sample];
    }),
  ) as Record<LabMetricId, MetricSample>;
  const { throttling, throttlingMethod } = first.configSettings;
  return {
    runs: runs.length,
    metrics,
    lighthouseVersion: first.lighthouseVersion,
    userAgent: first.userAgent,
    throttling: {
      method: throttlingMethod,
      rttMs: throttling.rttMs,
      throughputKbps: throttling.throughputKbps,
      cpuSlowdownMultiplier: throttling.cpuSlowdownMultiplier,
    },
    warnings: [
      ...new Set([
        ...runs.flatMap((lhr) => lhr.runWarnings),
        ...LAB_IDS.filter((id) => metrics[id].median === null).map(
          (id) => `${LAB_METRICS[id].label} could not be measured in any run.`,
        ),
      ]),
    ],
  };
}

/** The run whose LCP is closest to the median, used for diagnostics so they describe a typical load. */
export function representativeRun(runs: Lhr[]): Lhr {
  const measured = runs.filter((lhr) => Number.isFinite(metricValue(lhr, 'lcp')));
  const first = runs[0];
  if (!first) throw new Error('No Lighthouse runs');
  if (measured.length === 0) return first;
  const target = median(measured.map((lhr) => metricValue(lhr, 'lcp')));
  const distance = (lhr: Lhr) => Math.abs(metricValue(lhr, 'lcp') - target);
  return measured.reduce((best, lhr) => (distance(lhr) < distance(best) ? lhr : best));
}
