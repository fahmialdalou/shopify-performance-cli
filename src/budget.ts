import { readFile } from 'node:fs/promises';
import { FIELD_IDS, FIELD_METRICS, LAB_IDS, LAB_METRICS, type FieldMetricId, type LabMetricId } from './metrics.js';

export type Budget = {
  lab?: Partial<Record<LabMetricId, number>>;
  field?: Partial<Record<FieldMetricId, number>>;
};

export type BudgetCheck = {
  source: 'lab' | 'field';
  metric: string;
  label: string;
  limit: number;
  actual: number | null;
  passed: boolean | null;
};

/** Validates a budget file, reporting every problem at once. */
export function parseBudget(value: unknown): Budget {
  const problems: string[] = [];
  const budget: Budget = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Budget must be a JSON object');
  for (const [section, ids] of [
    ['lab', LAB_IDS],
    ['field', FIELD_IDS],
  ] as const) {
    const entries = (value as Record<string, unknown>)[section];
    if (entries === undefined) continue;
    if (typeof entries !== 'object' || entries === null || Array.isArray(entries)) {
      problems.push(`"${section}" must be an object`);
      continue;
    }
    const parsed: Record<string, number> = {};
    for (const [key, limit] of Object.entries(entries)) {
      if (!(ids as readonly string[]).includes(key))
        problems.push(`Unknown ${section} metric "${key}" (use ${ids.join(', ')})`);
      else if (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 0)
        problems.push(`${section}.${key} must be a non-negative number`);
      else if (section === 'lab' && key === 'score' && limit > 1)
        problems.push('lab.score is between 0 and 1 (0.9 for a score of 90)');
      else parsed[key] = limit;
    }
    budget[section] = parsed;
  }
  for (const key of Object.keys(value)) if (key !== 'lab' && key !== 'field') problems.push(`Unknown section "${key}"`);
  if (problems.length > 0) throw new Error(`Invalid budget:\n  ${problems.join('\n  ')}`);
  return budget;
}

export async function loadBudget(file: string): Promise<Budget> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read budget ${file}: ${(error as Error).message}`, { cause: error });
  }
  return parseBudget(raw);
}

/**
 * Lab limits apply to the median of the runs. The performance score is a minimum, every other
 * metric a maximum. A limit with no measurement (no field data, or a metric no run produced) is
 * reported as not checked, never as passed or failed.
 */
export function checkBudget(
  budget: Budget,
  lab: Record<LabMetricId, number | null>,
  field: Partial<Record<FieldMetricId, number>> | null,
): BudgetCheck[] {
  const checks: BudgetCheck[] = [];
  for (const [id, limit] of Object.entries(budget.lab ?? {}) as Array<[LabMetricId, number]>) {
    const actual = lab[id];
    const passed = actual === null ? null : LAB_METRICS[id].higherIsBetter ? actual >= limit : actual <= limit;
    checks.push({ source: 'lab', metric: id, label: LAB_METRICS[id].label, limit, actual, passed });
  }
  for (const [id, limit] of Object.entries(budget.field ?? {}) as Array<[FieldMetricId, number]>) {
    const actual = field?.[id] ?? null;
    checks.push({
      source: 'field',
      metric: id,
      label: FIELD_METRICS[id].label,
      limit,
      actual,
      passed: actual === null ? null : actual <= limit,
    });
  }
  return checks;
}
