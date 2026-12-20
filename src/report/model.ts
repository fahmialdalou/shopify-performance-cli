import type { BudgetCheck } from '../budget.js';
import type { Diagnostics } from '../diagnostics.js';
import type { FieldData } from '../field.js';
import type { Device, LabSummary } from '../lab.js';
import { LAB_IDS } from '../metrics.js';

export const SCHEMA_VERSION = 1;

export type FieldStatus =
  | { status: 'ok'; data: FieldData }
  | { status: 'not-requested' }
  | { status: 'no-data' }
  | { status: 'error'; message: string };

export type PageReport = {
  url: string;
  finalUrl: string;
  /** Things that make this page's numbers less trustworthy: Lighthouse warnings, redirects, missing metrics. */
  notices: string[];
  lab: LabSummary;
  field: FieldStatus;
  diagnostics: Diagnostics;
  budget: BudgetCheck[];
};

export type Report = {
  schemaVersion: typeof SCHEMA_VERSION;
  tool: { name: 'shopperf'; version: string };
  createdAt: string;
  device: Device;
  pages: PageReport[];
  /** Pages that could not be audited; the others are still reported. */
  failures: Array<{ url: string; error: string }>;
};

export const budgetFailed = (report: Report): boolean =>
  report.pages.some((page) => page.budget.some((check) => check.passed === false));

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isMetric = (value: unknown) =>
  isObject(value) &&
  (value['median'] === null || typeof value['median'] === 'number') &&
  (value['mad'] === undefined || value['mad'] === null || typeof value['mad'] === 'number');

/** Validates what `compare` and the renderers rely on, so a damaged file fails with a clear message. */
export function parseReport(value: unknown, source: string): Report {
  if (
    !isObject(value) ||
    !isObject(value['tool']) ||
    value['tool']['name'] !== 'shopperf' ||
    !Array.isArray(value['pages'])
  ) {
    throw new Error(`${source} is not a shopperf JSON report`);
  }
  if (value['schemaVersion'] !== SCHEMA_VERSION) {
    throw new Error(
      `${source} uses report schema ${String(value['schemaVersion'])}; this version reads ${String(SCHEMA_VERSION)}`,
    );
  }
  value['pages'].forEach((page: unknown, index) => {
    const lab = isObject(page) ? page['lab'] : undefined;
    const metrics = isObject(lab) ? lab['metrics'] : undefined;
    const valid =
      isObject(page) &&
      typeof page['url'] === 'string' &&
      isObject(page['field']) &&
      isObject(lab) &&
      typeof lab['runs'] === 'number' &&
      isObject(metrics) &&
      LAB_IDS.every((id) => isMetric(metrics[id]));
    if (!valid) throw new Error(`${source}: page ${String(index + 1)} is malformed`);
  });
  return { failures: [], ...value } as unknown as Report;
}
