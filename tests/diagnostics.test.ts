import { describe, expect, it } from 'vitest';
import { diagnose } from '../src/diagnostics.js';
import { representativeRun, summarize } from '../src/lab.js';
import { lhrBefore, lhrWith } from './helpers.js';

describe('diagnose (real Lighthouse 13 result of the fixture "before" page)', () => {
  const d = diagnose(lhrBefore());

  it('finds the LCP element and why it is late', () => {
    expect(d.lcpElement?.selector).toBe('body > img.hero');
    expect(d.lcpIssues).toEqual(['fetchpriority=high should be applied', 'LCP resources shouldn’t use loading=lazy']);
    expect(d.lcpPhases.map((phase) => phase.label)).toEqual([
      'Time to first byte',
      'Resource load delay',
      'Resource load duration',
      'Element render delay',
    ]);
  });

  it('classifies render-blocking requests and third parties', () => {
    expect(d.shopify).toBe(true);
    expect(d.renderBlocking.map((item) => item.category)).toEqual(['third-party', 'theme']);
    expect(d.thirdParties[0]?.entity).toBe('localhost');
    expect(d.unsizedImages[0]?.selector).toBe('body > img.hero');
    expect(d.layoutShifts[0]?.selector).toBe('body > main');
  });

  it('groups requests by Shopify source, largest first', () => {
    expect(d.requests[0]).toMatchObject({ category: 'shopify-files', count: 1 });
    expect(d.requests.map((group) => group.category)).toContain('theme');
  });

  it('lists opportunities with savings, biggest first', () => {
    expect(d.opportunities.map((item) => item.id)).toEqual(['image-delivery-insight', 'render-blocking-insight']);
  });

  it('drops first-party files that Lighthouse lists as third-party entities', () => {
    const lhr = lhrBefore();
    const audit = lhr.audits['third-parties-insight'];
    audit?.details?.items?.push({
      entity: 'theme.css',
      mainThreadTime: 0,
      transferSize: 471,
      subItems: { type: 'subitems', items: [{ url: 'http://127.0.0.1:4600/cdn/shop/t/1/assets/theme.css' }] },
    });
    expect(diagnose(lhr).thirdParties.map((party) => party.entity)).toEqual(['localhost']);
  });

  it('survives a result without the insight audits', () => {
    const lhr = lhrBefore();
    lhr.audits = {};
    expect(diagnose(lhr)).toMatchObject({ lcpElement: null, renderBlocking: [], requests: [], opportunities: [] });
  });
});

describe('summarize', () => {
  it('reports per-metric median, min and max', () => {
    const summary = summarize([
      lhrWith({ lcp: 3000, score: 0.7 }),
      lhrWith({ lcp: 2000, score: 0.9 }),
      lhrWith({ lcp: 2600, score: 0.8 }),
    ]);
    expect(summary.runs).toBe(3);
    expect(summary.metrics.lcp).toMatchObject({ median: 2600, min: 2000, max: 3000 });
    expect(summary.metrics.score.median).toBe(0.8);
    expect(summary.throttling.method).toBe('simulate');
  });

  it('picks the run closest to the median LCP for diagnostics', () => {
    const runs = [lhrWith({ lcp: 3000 }), lhrWith({ lcp: 2000 }), lhrWith({ lcp: 2600 })];
    expect(representativeRun(runs)).toBe(runs[2]);
  });
});
