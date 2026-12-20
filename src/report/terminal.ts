import type { Comparison } from '../compare.js';
import { FIELD_METRICS, LAB_IDS, LAB_METRICS, formatValue, rate, type Rating } from '../metrics.js';
import type { PageReport, Report } from './model.js';
import { RATING_TEXT, describeConditions, formatBytes, formatMs } from './format.js';

type Paint = (code: number, text: string) => string;

const RATING_COLOR: Record<Rating, number> = { good: 32, 'needs-improvement': 33, poor: 31 };

function page(report: Report, entry: PageReport, paint: Paint): string[] {
  const lines: string[] = [];
  const bold = (text: string) => paint(1, text);
  const dim = (text: string) => paint(2, text);
  const rating = (value: Rating) => paint(RATING_COLOR[value], RATING_TEXT[value].padEnd(18));

  lines.push(bold(entry.url) + (entry.diagnostics.shopify ? dim('  (Shopify storefront)') : ''));
  lines.push('');
  lines.push(`  ${bold('LAB')}  ${dim(`synthetic load: ${describeConditions(entry.lab, report.device)}`)}`);
  for (const id of LAB_IDS) {
    const definition = LAB_METRICS[id];
    const sample = entry.lab.metrics[id];
    const range =
      entry.lab.runs > 1 ? dim(`${formatValue(definition, sample.min)} – ${formatValue(definition, sample.max)}`) : '';
    lines.push(
      `  ${definition.label.padEnd(26)} ${formatValue(definition, sample.median).padStart(8)}  ${rating(rate(definition, sample.median))} ${range}`,
    );
  }
  lines.push(dim('  INP needs real interactions, so it exists only in field data. TBT is its closest lab proxy.'));
  lines.push('');

  const field = entry.field;
  if (field.status === 'ok') {
    const { data } = field;
    lines.push(
      `  ${bold('FIELD')}  ${dim(`real Chrome users, 75th percentile, ${data.collectionPeriod.first} to ${data.collectionPeriod.last} (CrUX, ${data.scope === 'url' ? 'this URL' : `whole origin ${data.key}`}, ${data.formFactor.toLowerCase()})`)}`,
    );
    for (const [id, metric] of Object.entries(data.metrics)) {
      const definition = FIELD_METRICS[id as keyof typeof FIELD_METRICS];
      lines.push(
        `  ${definition.label.padEnd(26)} ${formatValue(definition, metric.p75).padStart(8)}  ${rating(metric.rating)} ${dim(`${String(Math.round(metric.distribution[0] * 100))}% of loads good`)}`,
      );
    }
  } else {
    const reason = {
      'not-requested': 'not requested (pass --field with CRUX_API_KEY set)',
      'no-data': 'no CrUX data for this URL or its origin (not enough Chrome traffic)',
      error: field.status === 'error' ? field.message : '',
    }[field.status];
    lines.push(`  ${bold('FIELD')}  ${dim(reason)}`);
  }
  lines.push('');

  const d = entry.diagnostics;
  if (d.lcpElement) {
    lines.push(`  ${bold('LCP element')}  ${d.lcpElement.selector}`);
    for (const issue of d.lcpIssues) lines.push(`    ${paint(33, '!')} ${issue}`);
    if (d.lcpPhases.length > 0)
      lines.push(dim(`    ${d.lcpPhases.map((phase) => `${phase.label} ${formatMs(phase.ms)}`).join(' · ')}`));
  }
  if (d.renderBlocking.length > 0) {
    lines.push(`  ${bold('Render-blocking')}`);
    for (const item of d.renderBlocking)
      lines.push(`    ${formatMs(item.wastedMs).padStart(8)}  ${item.url} ${dim(`(${item.category})`)}`);
  }
  if (d.thirdParties.length > 0) {
    lines.push(`  ${bold('Third parties')} ${dim('(main-thread time)')}`);
    for (const party of d.thirdParties.slice(0, 5))
      lines.push(
        `    ${formatMs(party.mainThreadMs).padStart(8)}  ${party.entity} ${dim(formatBytes(party.transferBytes))}`,
      );
  }
  if (d.unsizedImages.length > 0) {
    lines.push(`  ${bold('Images without width and height')} ${dim('(cause layout shift)')}`);
    for (const image of d.unsizedImages) lines.push(`    ${image.selector || image.url}`);
  }
  lines.push(`  ${bold('Requests by source')}`);
  for (const group of d.requests)
    lines.push(
      `    ${group.label.padEnd(30)} ${String(group.count).padStart(4)}  ${formatBytes(group.transferBytes).padStart(9)}`,
    );
  if (d.opportunities.length > 0) {
    lines.push(`  ${bold('Opportunities')}`);
    for (const item of d.opportunities.slice(0, 6))
      lines.push(`    ${item.title}${item.displayValue ? dim(`  ${item.displayValue}`) : ''}`);
  }

  if (entry.budget.length > 0) {
    lines.push('');
    lines.push(`  ${bold('Budget')}`);
    for (const check of entry.budget) {
      const definition =
        check.source === 'lab'
          ? LAB_METRICS[check.metric as keyof typeof LAB_METRICS]
          : FIELD_METRICS[check.metric as keyof typeof FIELD_METRICS];
      const mark = check.passed === null ? paint(2, '–') : check.passed ? paint(32, '✓') : paint(31, '✗');
      const comparator = 'higherIsBetter' in definition && definition.higherIsBetter ? '≥' : '≤';
      const actual = check.actual === null ? 'no field data' : formatValue(definition, check.actual);
      lines.push(
        `    ${mark} ${check.source} ${check.label} ${comparator} ${formatValue(definition, check.limit)}: ${actual}`,
      );
    }
  }
  return lines;
}

export function formatAudit(report: Report, color = false): string {
  const paint: Paint = (code, text) => (color ? `\u001b[${String(code)}m${text}\u001b[0m` : text);
  return report.pages
    .flatMap((entry, index) => [...(index > 0 ? ['', ''] : []), ...page(report, entry, paint)])
    .join('\n');
}

export function formatComparison(comparison: Comparison, color = false): string {
  const paint: Paint = (code, text) => (color ? `\u001b[${String(code)}m${text}\u001b[0m` : text);
  const lines: string[] = [];
  for (const warning of comparison.warnings) lines.push(paint(33, `! ${warning}`));
  if (comparison.warnings.length > 0) lines.push('');
  for (const entry of comparison.pages) {
    lines.push(paint(1, entry.before === entry.after ? entry.before : `${entry.before}  →  ${entry.after}`));
    lines.push(paint(2, `  LAB (median)${' '.repeat(17)}before     after     change`));
    for (const metric of entry.metrics) {
      const definition = LAB_METRICS[metric.metric];
      const sign = metric.delta > 0 ? '+' : metric.delta < 0 ? '−' : '±';
      const change =
        definition.unit === 'score'
          ? `${sign}${String(Math.round(Math.abs(metric.delta) * 100))}`
          : `${sign}${formatValue(definition, Math.abs(metric.delta))}`;
      const verdict = {
        improved: paint(32, 'improved'),
        regressed: paint(31, 'regressed'),
        unchanged: paint(2, 'within noise'),
      }[metric.verdict];
      lines.push(
        `  ${metric.label.padEnd(26)} ${formatValue(definition, metric.before).padStart(8)}  ${formatValue(definition, metric.after).padStart(8)}  ${change.padStart(9)}  ${verdict}`,
      );
    }
    if (entry.field.length > 0) {
      lines.push(paint(2, '  FIELD (p75, previous 28 days; not used for verdicts)'));
      for (const row of entry.field) {
        const definition = FIELD_METRICS[row.metric];
        const show = (value: number | null) => (value === null ? '–' : formatValue(definition, value));
        lines.push(`  ${row.label.padEnd(26)} ${show(row.before).padStart(8)}  ${show(row.after).padStart(8)}`);
      }
    }
    lines.push('');
  }
  lines.push(
    comparison.regressions === 0
      ? paint(32, 'No regressions beyond noise.')
      : paint(
          31,
          `${String(comparison.regressions)} regression${comparison.regressions === 1 ? '' : 's'} beyond noise.`,
        ),
  );
  return lines.join('\n');
}
