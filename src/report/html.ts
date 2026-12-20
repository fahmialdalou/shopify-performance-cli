import type { Comparison } from '../compare.js';
import {
  FIELD_METRICS,
  LAB_IDS,
  LAB_METRICS,
  formatValue,
  labDefinition,
  rate,
  type MetricDefinition,
  type Rating,
} from '../metrics.js';
import type { PageReport, Report } from './model.js';
import {
  RATING_TEXT,
  VERDICT_TEXT,
  describeConditions,
  formatBytes,
  formatChange,
  formatMs,
  scopeNote,
} from './format.js';

const escape = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const STYLE = `
:root{color-scheme:light dark;--badge-text:#fff;--bg:#f7f7f5;--card:#fff;--text:#1c1c1a;--muted:#62625d;--line:#e3e2dc;--good:#0a7d45;--ni:#a35b00;--poor:#c4261d;--lab:#2f5bd3;--field:#7a3fc2}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--card:#1e1e1c;--text:#ecebe6;--muted:#a3a29b;--line:#33332f;--good:#3fbf7f;--ni:#f0a43a;--poor:#ff6b5e;--lab:#7f9dff;--field:#c39bff;--badge-text:#141413}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1080px;margin:0 auto;padding:32px 20px 64px}header.top{display:flex;justify-content:space-between;align-items:baseline;gap:16px;flex-wrap:wrap;margin-bottom:24px}
h1{font-size:22px;margin:0}h2{font-size:18px;margin:0 0 4px;word-break:break-all}h3{font-size:14px;text-transform:uppercase;letter-spacing:.06em;margin:0}
.muted{color:var(--muted)}.page{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px;margin-bottom:24px}
.source{display:flex;align-items:center;gap:10px;margin:24px 0 10px}.badge{display:inline-block;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;color:var(--badge-text)}
.badge.lab{background:var(--lab)}.badge.field{background:var(--field)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.metric{border:1px solid var(--line);border-left:4px solid var(--muted);border-radius:8px;padding:10px 12px}
.metric.good{border-left-color:var(--good)}.metric.needs-improvement{border-left-color:var(--ni)}.metric.poor{border-left-color:var(--poor)}
.metric .name{font-size:13px;color:var(--muted)}.metric .value{font-size:24px;font-weight:650;font-variant-numeric:tabular-nums}
.metric .rating{font-size:12px;font-weight:600}.good .rating{color:var(--good)}.needs-improvement .rating{color:var(--ni)}.poor .rating{color:var(--poor)}
.dist{display:flex;height:6px;border-radius:3px;overflow:hidden;margin-top:6px}.dist span:nth-child(1){background:var(--good)}.dist span:nth-child(2){background:var(--ni)}.dist span:nth-child(3){background:var(--poor)}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{font-weight:600;color:var(--muted)}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}code{font-size:13px;word-break:break-all}
.diag{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px;margin-top:8px}.note{font-size:13px;color:var(--muted);margin:8px 0 0}
.pass{color:var(--good);font-weight:600}.fail{color:var(--poor);font-weight:600}.improved{color:var(--good);font-weight:600}.regressed{color:var(--poor);font-weight:600}
.warning{background:color-mix(in srgb,var(--ni) 14%,transparent);border-radius:8px;padding:8px 12px;margin-bottom:12px}
`;

function shell(title: string, subtitle: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header class="top"><h1>${escape(title)}</h1><span class="muted">${escape(subtitle)}</span></header>
${body}
</main>
</body>
</html>
`;
}

function card(definition: MetricDefinition, value: number | null, rating: Rating, extra = ''): string {
  return `<div class="metric ${rating}"><div class="name">${escape(definition.label)}</div><div class="value">${escape(formatValue(definition, value))}</div><div class="rating">${RATING_TEXT[rating]}</div>${extra}</div>`;
}

function labSection(report: Report, page: PageReport): string {
  const cards = LAB_IDS.map((id) => {
    const definition = labDefinition(id, report.device);
    const sample = page.lab.metrics[id];
    const range =
      page.lab.runs > 1
        ? `<div class="note">${escape(formatValue(definition, sample.min))} – ${escape(formatValue(definition, sample.max))}</div>`
        : '';
    return card(definition, sample.median, rate(definition, sample.median), range);
  }).join('');
  return `<div class="source"><span class="badge lab">Lab</span><span class="muted">${escape(`Synthetic page load: ${describeConditions(page.lab, report.device)}`)}</span></div>
<div class="grid">${cards}</div>
<p class="note">Lab numbers come from one machine under fixed throttling. They are for finding causes and comparing changes, not for describing what customers experience. INP needs real interactions and exists only in field data; Total Blocking Time is its closest lab proxy.</p>`;
}

function fieldSection(page: PageReport): string {
  const field = page.field;
  if (field.status !== 'ok') {
    const reason = {
      'not-requested':
        'Not requested. Run with <code>--field</code> and a <code>CRUX_API_KEY</code> to add real-user data.',
      'no-data': 'The Chrome UX Report has no data for this URL or its origin; it needs enough Chrome traffic.',
      error: field.status === 'error' ? escape(field.message) : '',
    }[field.status];
    return `<div class="source"><span class="badge field">Field</span><span class="muted">${reason}</span></div>`;
  }
  const { data } = field;
  const cards = Object.entries(data.metrics)
    .map(([id, metric]) => {
      const definition = FIELD_METRICS[id as keyof typeof FIELD_METRICS];
      const [good, ni, poor] = metric.distribution.map((share) => `${(share * 100).toFixed(1)}%`);
      const bar = `<div class="dist" role="img" aria-label="${escape(`${good ?? ''} good, ${ni ?? ''} needs improvement, ${poor ?? ''} poor`)}"><span style="width:${good ?? '0%'}"></span><span style="width:${ni ?? '0%'}"></span><span style="width:${poor ?? '0%'}"></span></div>`;
      return card(definition, metric.p75, metric.rating, bar);
    })
    .join('');
  const scope =
    data.scope === 'url' ? 'this URL' : `the whole origin ${data.key} (this URL has too little traffic on its own)`;
  return `<div class="source"><span class="badge field">Field</span><span class="muted">${escape(`Real Chrome users, 75th percentile, ${data.collectionPeriod.first} to ${data.collectionPeriod.last}, ${data.formFactor.toLowerCase()}, for ${scope}. Source: Chrome UX Report.`)}</span></div>
<div class="grid">${cards}</div>`;
}

function table(headings: string[], rows: string[][], numeric: number[] = []): string {
  const head = headings
    .map((heading, index) => `<th${numeric.includes(index) ? ' class="num"' : ''}>${escape(heading)}</th>`)
    .join('');
  const body = rows
    .map(
      (row) =>
        `<tr>${row.map((cell, index) => `<td${numeric.includes(index) ? ' class="num"' : ''}>${cell}</td>`).join('')}</tr>`,
    )
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function diagnostics(page: PageReport): string {
  const d = page.diagnostics;
  const blocks: string[] = [];
  if (d.lcpElement) {
    const issues = d.lcpIssues.map((issue) => `<li>${escape(issue)}</li>`).join('');
    const phases = table(
      ['LCP phase', 'Time'],
      d.lcpPhases.map((phase) => [escape(phase.label), escape(formatMs(phase.ms))]),
      [1],
    );
    blocks.push(
      `<section><h3>Largest Contentful Paint element</h3><p><code>${escape(d.lcpElement.snippet || d.lcpElement.selector)}</code></p>${issues ? `<ul>${issues}</ul>` : ''}${d.lcpPhases.length ? phases : ''}</section>`,
    );
  }
  if (d.renderBlocking.length > 0) {
    blocks.push(
      `<section><h3>Render-blocking requests</h3>${table(
        ['Request', 'Source', 'Duration'],
        d.renderBlocking.map((item) => [
          `<code>${escape(item.url)}</code>`,
          escape(item.category),
          escape(formatMs(item.wastedMs)),
        ]),
        [2],
      )}</section>`,
    );
  }
  if (d.thirdParties.length > 0) {
    blocks.push(
      `<section><h3>Third parties</h3>${table(
        ['Entity', 'Main thread', 'Transfer'],
        d.thirdParties.map((party) => [
          escape(party.entity),
          escape(formatMs(party.mainThreadMs)),
          escape(formatBytes(party.transferBytes)),
        ]),
        [1, 2],
      )}</section>`,
    );
  }
  if (d.unsizedImages.length > 0 || d.layoutShifts.length > 0) {
    const shifts = d.layoutShifts.map((shift) => [`<code>${escape(shift.selector)}</code>`, shift.score.toFixed(3)]);
    const unsized = d.unsizedImages
      .map((image) => `<li><code>${escape(image.selector || image.url)}</code></li>`)
      .join('');
    blocks.push(
      `<section><h3>Layout shifts</h3>${shifts.length ? table(['Shifted element', 'Score'], shifts, [1]) : ''}${unsized ? `<p class="note">Images without width and height:</p><ul>${unsized}</ul>` : ''}</section>`,
    );
  }
  blocks.push(
    `<section><h3>Requests by source</h3>${table(
      ['Source', 'Requests', 'Transfer'],
      d.requests.map((group) => [escape(group.label), String(group.count), escape(formatBytes(group.transferBytes))]),
      [1, 2],
    )}<p class="note">Grouped by Shopify URL conventions (theme assets, store files, app embeds, app proxy); a heuristic.</p></section>`,
  );
  if (d.opportunities.length > 0) {
    blocks.push(
      `<section><h3>Opportunities</h3>${table(
        ['Lighthouse audit', 'Estimate'],
        d.opportunities.slice(0, 8).map((item) => [escape(item.title), escape(item.displayValue)]),
      )}</section>`,
    );
  }
  return `<div class="diag">${blocks.join('')}</div>`;
}

function budget(page: PageReport): string {
  if (page.budget.length === 0) return '';
  const rows = page.budget.map((check) => {
    const definition =
      check.source === 'lab'
        ? LAB_METRICS[check.metric as keyof typeof LAB_METRICS]
        : FIELD_METRICS[check.metric as keyof typeof FIELD_METRICS];
    const comparator = definition.higherIsBetter ? '≥' : '≤';
    const status =
      check.passed === null
        ? '<span class="muted">not checked</span>'
        : check.passed
          ? '<span class="pass">pass</span>'
          : '<span class="fail">fail</span>';
    return [
      escape(`${check.source === 'lab' ? 'Lab' : 'Field'}: ${check.label}`),
      escape(`${comparator} ${formatValue(definition, check.limit)}`),
      escape(
        check.actual === null
          ? check.source === 'field'
            ? 'no field data'
            : 'not measured'
          : formatValue(definition, check.actual),
      ),
      status,
    ];
  });
  return `<div class="source"><h3>Budget</h3></div>${table(['Metric', 'Limit', 'Actual', 'Result'], rows)}`;
}

export function renderAuditHtml(report: Report): string {
  const pages = report.pages
    .map(
      (page) => `<section class="page" aria-label="${escape(page.url)}">
<h2>${escape(page.url)}</h2>${page.diagnostics.shopify ? '<span class="muted">Shopify storefront detected from its requests</span>' : ''}
${page.notices.map((notice) => `<div class="warning">${escape(notice)}</div>`).join('')}
${labSection(report, page)}
${fieldSection(page)}
<div class="source"><h3>Diagnostics</h3><span class="muted">from the run closest to the median LCP</span></div>
${diagnostics(page)}
${budget(page)}
</section>`,
    )
    .join('\n');
  return shell(
    'Storefront performance report',
    `shopperf ${report.tool.version} · ${new Date(report.createdAt).toUTCString()}`,
    report.failures
      .map((failure) => `<div class="warning">Could not audit ${escape(failure.url)}: ${escape(failure.error)}</div>`)
      .join('') + pages,
  );
}

export function renderComparisonHtml(comparison: Comparison, version: string): string {
  const warnings = comparison.warnings.map((warning) => `<div class="warning">${escape(warning)}</div>`).join('');
  const pages = comparison.pages
    .map((page) => {
      const rows = page.metrics.map((metric) => {
        const definition = LAB_METRICS[metric.metric];
        const change = formatChange(definition, metric);
        const percent =
          metric.deltaPercent === null
            ? ''
            : ` (${metric.deltaPercent > 0 ? '+' : ''}${metric.deltaPercent.toFixed(0)}%)`;
        const verdictClass = { improved: 'improved', regressed: 'regressed', unchanged: 'muted', unknown: 'muted' }[
          metric.verdict
        ];
        const verdict = `<span class="${verdictClass}">${VERDICT_TEXT[metric.verdict]}</span>`;
        return [
          escape(metric.label),
          escape(formatValue(definition, metric.before)),
          escape(formatValue(definition, metric.after)),
          escape(change + percent),
          verdict,
        ];
      });
      const field = page.field.length
        ? `<div class="source"><span class="badge field">Field</span><span class="muted">p75 over the previous 28 days. Shown for context only: a deploy needs weeks to show up here. “(origin)” marks whole-site data used when the URL has too little traffic; for a theme preview URL that is the live theme’s data.</span></div>${table(
            ['Metric', 'Before', 'After'],
            page.field.map((row) => {
              const definition = FIELD_METRICS[row.metric];
              const show = (value: number | null, scope: 'url' | 'origin' | null) =>
                value === null ? '–' : formatValue(definition, value) + scopeNote(scope);
              return [
                escape(row.label),
                escape(show(row.before, row.beforeScope)),
                escape(show(row.after, row.afterScope)),
              ];
            }),
            [1, 2],
          )}`
        : '';
      const title = page.before === page.after ? page.before : `${page.before} → ${page.after}`;
      return `<section class="page"><h2>${escape(title)}</h2>
<div class="source"><span class="badge lab">Lab</span><span class="muted">Median of each side's runs. A change counts only when it exceeds the noise rules in the docs.</span></div>
${table(['Metric', 'Before', 'After', 'Change', 'Verdict'], rows, [1, 2, 3])}
${field}</section>`;
    })
    .join('\n');
  const summary = `<p class="${comparison.regressions === 0 ? 'pass' : 'fail'}">${comparison.regressions === 0 ? 'No regressions beyond noise.' : `${String(comparison.regressions)} regression${comparison.regressions === 1 ? '' : 's'} beyond noise.`}</p>`;
  return shell('Before / after comparison', `shopperf ${version} · ${comparison.device}`, warnings + summary + pages);
}
