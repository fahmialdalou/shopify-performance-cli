import { checkBudget, type Budget } from './budget.js';
import { diagnose } from './diagnostics.js';
import { fetchFieldData } from './field.js';
import { representativeRun, runLighthouse, summarize, withChrome, type ChromeOptions, type Device } from './lab.js';
import type { Lhr } from './lhr.js';
import type { FieldMetricId, LabMetricId } from './metrics.js';
import { SCHEMA_VERSION, type FieldStatus, type PageReport, type Report } from './report/model.js';

export type AuditOptions = ChromeOptions & {
  runs: number;
  device: Device;
  budget?: Budget | undefined;
  cruxKey?: string | undefined;
  version: string;
  fetch?: typeof fetch;
  onProgress?: ((message: string) => void) | undefined;
};

async function field(url: string, options: AuditOptions): Promise<FieldStatus> {
  if (!options.cruxKey) return { status: 'not-requested' };
  try {
    const data = await fetchFieldData(url, options.device, options.cruxKey, options.fetch);
    return data ? { status: 'ok', data } : { status: 'no-data' };
  } catch (error) {
    return { status: 'error', message: (error as Error).message };
  }
}

async function auditPage(url: string, port: number, options: AuditOptions): Promise<PageReport> {
  const progress = options.onProgress ?? (() => undefined);
  const runs: Lhr[] = [];
  for (let run = 1; run <= options.runs; run++) {
    progress(`${url}  run ${String(run)}/${String(options.runs)}`);
    runs.push(await runLighthouse(url, port, options.device));
  }
  const lab = summarize(runs);
  const representative = representativeRun(runs);
  const fieldStatus = await field(url, options);
  const fieldValues =
    fieldStatus.status === 'ok'
      ? (Object.fromEntries(
          Object.entries(fieldStatus.data.metrics).map(([id, metric]) => [id, metric.p75]),
        ) as Partial<Record<FieldMetricId, number>>)
      : null;
  const medians = Object.fromEntries(Object.entries(lab.metrics).map(([id, sample]) => [id, sample.median])) as Record<
    LabMetricId,
    number | null
  >;
  const finalUrl = representative.finalDisplayedUrl;
  const redirected = new URL(finalUrl).href !== new URL(url).href;
  return {
    url,
    finalUrl,
    notices: [...(redirected ? [`Redirected to ${finalUrl}; the numbers describe that page.`] : []), ...lab.warnings],
    lab,
    field: fieldStatus,
    diagnostics: diagnose(representative),
    budget: options.budget ? checkBudget(options.budget, medians, fieldValues) : [],
  };
}

/** Audits each page; a page that fails is recorded in `failures` and the others still run. */
export async function audit(urls: string[], options: AuditOptions): Promise<Report> {
  const pages: PageReport[] = [];
  const failures: Report['failures'] = [];
  await withChrome(options, async (port) => {
    for (const url of urls) {
      try {
        pages.push(await auditPage(url, port, options));
      } catch (error) {
        failures.push({ url, error: (error as Error).message });
      }
    }
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    tool: { name: 'shopperf', version: options.version },
    createdAt: new Date().toISOString(),
    device: options.device,
    pages,
    failures,
  };
}
