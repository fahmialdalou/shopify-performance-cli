import { isRecord, items, type Lhr } from './lhr.js';
import { CATEGORY_LABELS, classifyRequest, looksLikeShopify, type RequestCategory } from './shopify.js';

export type RequestGroup = { category: RequestCategory; label: string; count: number; transferBytes: number };

export type Opportunity = { id: string; title: string; displayValue: string; savings: Record<string, number> };

export type Diagnostics = {
  shopify: boolean;
  lcpElement: { selector: string; snippet: string } | null;
  lcpPhases: Array<{ label: string; ms: number }>;
  lcpIssues: string[];
  renderBlocking: Array<{ url: string; category: RequestCategory; wastedMs: number }>;
  thirdParties: Array<{ entity: string; mainThreadMs: number; transferBytes: number }>;
  unsizedImages: Array<{ url: string; selector: string }>;
  layoutShifts: Array<{ selector: string; score: number }>;
  requests: RequestGroup[];
  opportunities: Opportunity[];
};

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

function node(value: unknown): { selector: string; snippet: string } | null {
  if (!isRecord(value) || value['type'] !== 'node') return null;
  return { selector: str(value['selector']), snippet: str(value['snippet']) };
}

/** Lighthouse "insight" audits nest a table and a node inside a list; flatten one level. */
function nested(entries: unknown[]): unknown[] {
  return entries.flatMap((entry): unknown[] => {
    const inner: unknown = isRecord(entry) ? entry['items'] : undefined;
    return Array.isArray(inner) ? (inner as unknown[]) : [entry];
  });
}

/**
 * Lighthouse groups requests into entities by registrable domain. For hosts without one (an
 * internal name such as `fixture`, an IP) it can report the page's own files as third parties, so
 * keep an entity only when at least one of its requests is on another host.
 */
function isThirdParty(row: Record<string, unknown>, pageUrl: string): boolean {
  const sub = row['subItems'];
  const urls =
    isRecord(sub) && Array.isArray(sub['items'])
      ? (sub['items'] as unknown[]).filter(isRecord).map((item) => str(item['url']))
      : [];
  return urls.length === 0 || urls.some((url) => classifyRequest(url, pageUrl) === 'third-party');
}

function lcp(lhr: Lhr): Pick<Diagnostics, 'lcpElement' | 'lcpPhases' | 'lcpIssues'> {
  const breakdown = items(lhr.audits['lcp-breakdown-insight']);
  const element = breakdown.map(node).find((value) => value !== null) ?? null;
  const lcpPhases = nested(breakdown.filter((entry) => isRecord(entry) && entry['type'] === 'table'))
    .filter(isRecord)
    .map((row) => ({ label: str(row['label']), ms: num(row['duration']) }))
    .filter((row) => row.label !== '');

  const checklist = items(lhr.audits['lcp-discovery-insight']).find(
    (entry) => isRecord(entry) && entry['type'] === 'checklist',
  );
  const lcpIssues =
    isRecord(checklist) && isRecord(checklist['items'])
      ? Object.values(checklist['items'])
          .filter((check) => isRecord(check) && check['value'] === false)
          .map((check) => str((check as Record<string, unknown>)['label']))
      : [];
  return { lcpElement: element, lcpPhases, lcpIssues };
}

function groupRequests(lhr: Lhr, pageUrl: string): RequestGroup[] {
  const groups = new Map<RequestCategory, RequestGroup>();
  for (const request of items(lhr.audits['network-requests'])) {
    if (!isRecord(request)) continue;
    const category = classifyRequest(str(request['url']), pageUrl);
    const group = groups.get(category) ?? { category, label: CATEGORY_LABELS[category], count: 0, transferBytes: 0 };
    group.count += 1;
    group.transferBytes += num(request['transferSize']);
    groups.set(category, group);
  }
  return [...groups.values()].sort((a, b) => b.transferBytes - a.transferBytes);
}

function opportunities(lhr: Lhr): Opportunity[] {
  const weight = (savings: Record<string, number>) =>
    (savings['LCP'] ?? 0) + (savings['FCP'] ?? 0) + (savings['TBT'] ?? 0);
  return Object.values(lhr.audits)
    .filter(
      (audit) =>
        audit.score !== null &&
        audit.score < 0.9 &&
        audit.scoreDisplayMode !== 'informative' &&
        audit.scoreDisplayMode !== 'notApplicable' &&
        audit.metricSavings !== undefined &&
        Object.values(audit.metricSavings).some((value) => value > 0),
    )
    .map((audit) => ({
      id: audit.id,
      title: audit.title,
      displayValue: audit.displayValue ?? '',
      savings: audit.metricSavings ?? {},
    }))
    .sort((a, b) => weight(b.savings) - weight(a.savings));
}

export function diagnose(lhr: Lhr): Diagnostics {
  const pageUrl = lhr.finalDisplayedUrl;
  const requests = groupRequests(lhr, pageUrl);
  const shifts = nested(items(lhr.audits['cls-culprits-insight']))
    .filter(isRecord)
    .map((row) => ({ element: node(row['node']), score: num(row['score']) }))
    .filter((row): row is { element: { selector: string; snippet: string }; score: number } => row.element !== null);

  return {
    shopify: looksLikeShopify(requests.map((group) => group.category)),
    ...lcp(lhr),
    renderBlocking: items(lhr.audits['render-blocking-insight'])
      .filter(isRecord)
      .map((row) => ({
        url: str(row['url']),
        category: classifyRequest(str(row['url']), pageUrl),
        wastedMs: num(row['wastedMs']),
      }))
      .sort((a, b) => b.wastedMs - a.wastedMs),
    thirdParties: items(lhr.audits['third-parties-insight'])
      .filter(isRecord)
      .filter((row) => isThirdParty(row, pageUrl))
      .map((row) => ({
        entity: str(row['entity']),
        mainThreadMs: num(row['mainThreadTime']),
        transferBytes: num(row['transferSize']),
      }))
      .sort((a, b) => b.mainThreadMs - a.mainThreadMs),
    unsizedImages: items(lhr.audits['unsized-images'])
      .filter(isRecord)
      .map((row) => ({ url: str(row['url']), selector: node(row['node'])?.selector ?? '' })),
    layoutShifts: shifts.map((row) => ({ selector: row.element.selector, score: row.score })),
    requests,
    opportunities: opportunities(lhr),
  };
}
