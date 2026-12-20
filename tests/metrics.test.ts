import { describe, expect, it } from 'vitest';
import { FIELD_METRICS, LAB_METRICS, formatValue, labDefinition, mad, median, rate } from '../src/metrics.js';
import { classifyRequest, looksLikeShopify } from '../src/shopify.js';

describe('ratings', () => {
  it('uses the Core Web Vitals boundaries, good inclusive', () => {
    expect(rate(FIELD_METRICS.lcp, 2500)).toBe('good');
    expect(rate(FIELD_METRICS.lcp, 2501)).toBe('needs-improvement');
    expect(rate(FIELD_METRICS.lcp, 4000)).toBe('needs-improvement');
    expect(rate(FIELD_METRICS.lcp, 4001)).toBe('poor');
    expect(rate(FIELD_METRICS.inp, 200)).toBe('good');
    expect(rate(FIELD_METRICS.cls, 0.26)).toBe('poor');
  });

  it('treats the score as higher-is-better', () => {
    expect(rate(LAB_METRICS.score, 0.9)).toBe('good');
    expect(rate(LAB_METRICS.score, 0.5)).toBe('needs-improvement');
    expect(rate(LAB_METRICS.score, 0.49)).toBe('poor');
  });

  it("rates lab metrics with Lighthouse's own points for the device", () => {
    expect(rate(labDefinition('lcp', 'mobile'), 2400)).toBe('good');
    expect(rate(labDefinition('lcp', 'desktop'), 2400)).toBe('needs-improvement');
    expect(rate(labDefinition('tbt', 'desktop'), 351)).toBe('poor');
    expect(rate(labDefinition('cls', 'desktop'), 0.05)).toBe('good');
  });

  it('rates and formats a missing value as unknown', () => {
    expect(rate(LAB_METRICS.score, null)).toBe('unknown');
    expect(formatValue(LAB_METRICS.score, null)).toBe('n/a');
  });

  it('formats values by unit', () => {
    expect(formatValue(LAB_METRICS.lcp, 2400)).toBe('2.40 s');
    expect(formatValue(LAB_METRICS.tbt, 120.4)).toBe('120 ms');
    expect(formatValue(LAB_METRICS.cls, 0.1)).toBe('0.100');
    expect(formatValue(LAB_METRICS.score, 0.734)).toBe('73');
  });

  it('takes the median of odd and even samples', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNaN();
  });

  it('measures spread with the median absolute deviation, which one outlier does not move much', () => {
    expect(mad([3000, 3050, 3100])).toBe(50);
    expect(mad([3000, 3050, 3100, 3075, 9000])).toBe(25);
  });
});

describe('classifyRequest', () => {
  const page = 'https://shop.example/products/sweater';
  it.each([
    ['https://shop.example/products/sweater', 'document'],
    ['https://shop.example/cdn/shop/t/12/assets/base.css', 'theme'],
    ['https://shop.example/cdn/shop/files/hero.jpg?width=800', 'shopify-files'],
    ['https://shop.example/cdn/shop/products/sweater.jpg', 'shopify-files'],
    ['https://shop.example/cdn/shop/collections/sale.jpg?v=1', 'shopify-files'],
    ['https://shop.example/cdn/fonts/assistant/assistant_n4.abc.woff2', 'shopify-platform'],
    ['https://shop.example/products/sweater?section_id=reviews', 'first-party-other'],
    ['https://shop.example/cdn/shopifycloud/portable-wallets/latest/x.js', 'shopify-platform'],
    ['https://cdn.shopify.com/extensions/0a1b/reviews-1.2.3/assets/widget.js', 'app-extension'],
    ['https://cdn.shopify.com/s/files/1/0001/files/logo.png', 'shopify-files'],
    ['https://shop.example/apps/reviews/summary', 'app-proxy'],
    ['https://shop.example/a/loyalty', 'app-proxy'],
    ['https://shop.example/search?q=x', 'first-party-other'],
    ['https://www.googletagmanager.com/gtm.js', 'third-party'],
    ['not a url', 'third-party'],
  ])('%s → %s', (url, category) => {
    expect(classifyRequest(url, page)).toBe(category);
  });

  it('detects a storefront only from Shopify-hosted assets', () => {
    expect(looksLikeShopify(['document', 'third-party'])).toBe(false);
    expect(looksLikeShopify(['document', 'theme'])).toBe(true);
  });
});
