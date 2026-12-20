import type { Device } from './lab.js';
import { FIELD_IDS, FIELD_METRICS, rate, type FieldMetricId, type Rating } from './metrics.js';

export type FieldMetric = {
  p75: number;
  rating: Rating;
  /** Share of page loads in the good / needs-improvement / poor ranges. */
  distribution: [number, number, number];
};

export type FieldData = {
  source: 'crux';
  scope: 'url' | 'origin';
  key: string;
  formFactor: 'PHONE' | 'DESKTOP';
  collectionPeriod: { first: string; last: string };
  metrics: Partial<Record<FieldMetricId, FieldMetric>>;
};

export const CRUX_ENDPOINT = 'https://chromeuxreport.googleapis.com/v1/records:queryRecord';

type Fetch = typeof fetch;

const date = (value: unknown): string => {
  if (typeof value !== 'object' || value === null) return '';
  const { year, month, day } = value as { year?: number; month?: number; day?: number };
  return year && month && day
    ? `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    : '';
};

type CruxRecord = {
  record?: {
    key?: Record<string, string>;
    metrics?: Record<string, { percentiles?: { p75?: number | string }; histogram?: Array<{ density?: number }> }>;
    collectionPeriod?: { firstDate?: unknown; lastDate?: unknown };
  };
};

export function parseRecord(
  body: CruxRecord,
  scope: 'url' | 'origin',
  key: string,
  formFactor: 'PHONE' | 'DESKTOP',
): FieldData {
  const metrics: Partial<Record<FieldMetricId, FieldMetric>> = {};
  for (const id of FIELD_IDS) {
    const metric = body.record?.metrics?.[FIELD_METRICS[id].crux];
    const p75 = Number(metric?.percentiles?.p75);
    if (!Number.isFinite(p75)) continue;
    const density = (index: number) => metric?.histogram?.[index]?.density ?? 0;
    metrics[id] = { p75, rating: rate(FIELD_METRICS[id], p75), distribution: [density(0), density(1), density(2)] };
  }
  return {
    source: 'crux',
    scope,
    key,
    formFactor,
    collectionPeriod: {
      first: date(body.record?.collectionPeriod?.firstDate),
      last: date(body.record?.collectionPeriod?.lastDate),
    },
    metrics,
  };
}

/**
 * p75 field data from the Chrome UX Report for the page, falling back to the whole origin when the
 * page has too little traffic. Returns null when neither has data. The API key goes in the query
 * string as the API documents; it is never logged.
 */
export async function fetchFieldData(
  url: string,
  device: Device,
  apiKey: string,
  fetchImpl: Fetch = fetch,
): Promise<FieldData | null> {
  const formFactor = device === 'desktop' ? 'DESKTOP' : 'PHONE';
  const metrics = FIELD_IDS.map((id) => FIELD_METRICS[id].crux);
  const query = async (scope: 'url' | 'origin', key: string) => {
    const response = await fetchImpl(`${CRUX_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ [scope]: key, formFactor, metrics }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const message = /"message":\s*"([^"]+)"/.exec(detail)?.[1] ?? `HTTP ${String(response.status)}`;
      throw new Error(`CrUX API: ${message}`);
    }
    return parseRecord((await response.json()) as CruxRecord, scope, key, formFactor);
  };
  return (await query('url', url)) ?? (await query('origin', new URL(url).origin));
}
