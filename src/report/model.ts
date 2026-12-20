import type { BudgetCheck } from '../budget.js';
import type { Diagnostics } from '../diagnostics.js';
import type { FieldData } from '../field.js';
import type { Device, LabSummary } from '../lab.js';

export const SCHEMA_VERSION = 1;

export type FieldStatus =
  | { status: 'ok'; data: FieldData }
  | { status: 'not-requested' }
  | { status: 'no-data' }
  | { status: 'error'; message: string };

export type PageReport = {
  url: string;
  finalUrl: string;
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
};

export const budgetFailed = (report: Report): boolean =>
  report.pages.some((page) => page.budget.some((check) => check.passed === false));

export function parseReport(value: unknown, source: string): Report {
  const report = value as Partial<Report> | null;
  if (
    typeof report !== 'object' ||
    report === null ||
    report.tool?.name !== 'shopperf' ||
    !Array.isArray(report.pages)
  ) {
    throw new Error(`${source} is not a shopperf JSON report`);
  }
  if (report.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(
      `${source} uses report schema ${String(report.schemaVersion)}; this version reads ${String(SCHEMA_VERSION)}`,
    );
  }
  return report as Report;
}
