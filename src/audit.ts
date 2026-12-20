import { checkBudget, type Budget } from './budget.js';
import { diagnose } from './diagnostics.js';
import { fetchFieldData } from './field.js';
import { representativeRun, runLighthouse, summarize, withChrome, type ChromeOptions, type Device } from './lab.js';
import type { Lhr } from './lhr.js';
import type { FieldMetricId } from './metrics.js';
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

export async function audit(urls: string[], options: AuditOptions): Promise<Report> {
  const progress = options.onProgress ?? (() => undefined);
  const pages: PageReport[] = [];
  await withChrome(options, async (port) => {
    for (const url of urls) {
      const runs: Lhr[] = [];
      for (let run = 1; run <= options.runs; run++) {
        progress(`${url}  run ${String(run)}/${String(options.runs)}`);
        runs.push(await runLighthouse(url, port, options.device));
      }
      const lab = summarize(runs);
      const fieldStatus = await field(url, options);
      const fieldValues =
        fieldStatus.status === 'ok'
          ? (Object.fromEntries(
              Object.entries(fieldStatus.data.metrics).map(([id, metric]) => [id, metric.p75]),
            ) as Partial<Record<FieldMetricId, number>>)
          : null;
      const medians = Object.fromEntries(
        Object.entries(lab.metrics).map(([id, sample]) => [id, sample.median]),
      ) as Parameters<typeof checkBudget>[1];
      pages.push({
        url,
        finalUrl: representativeRun(runs).finalDisplayedUrl,
        lab,
        field: fieldStatus,
        diagnostics: diagnose(representativeRun(runs)),
        budget: options.budget ? checkBudget(options.budget, medians, fieldValues) : [],
      });
    }
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    tool: { name: 'shopperf', version: options.version },
    createdAt: new Date().toISOString(),
    device: options.device,
    pages,
  };
}
