import { describe, expect, it, vi } from 'vitest';
import { CRUX_ENDPOINT, fetchFieldData } from '../src/field.js';

const RECORD = {
  record: {
    key: { url: 'https://shop.example/', formFactor: 'PHONE' },
    metrics: {
      largest_contentful_paint: {
        histogram: [
          { start: 0, end: 2500, density: 0.71 },
          { start: 2500, end: 4000, density: 0.19 },
          { start: 4000, density: 0.1 },
        ],
        percentiles: { p75: 2730 },
      },
      cumulative_layout_shift: {
        histogram: [
          { start: '0.00', end: '0.10', density: 0.9 },
          { start: '0.10', end: '0.25', density: 0.06 },
          { start: '0.25', density: 0.04 },
        ],
        percentiles: { p75: '0.05' },
      },
      interaction_to_next_paint: { percentiles: { p75: 180 }, histogram: [] },
    },
    collectionPeriod: { firstDate: { year: 2026, month: 11, day: 20 }, lastDate: { year: 2026, month: 12, day: 17 } },
  },
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('fetchFieldData', () => {
  it('queries the URL with the form factor and parses p75 values, including CLS sent as a string', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(json(200, RECORD)));
    const data = await fetchFieldData('https://shop.example/', 'mobile', 'k3y', fetchImpl);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${CRUX_ENDPOINT}?key=k3y`);
    expect(JSON.parse(init.body as string)).toMatchObject({ url: 'https://shop.example/', formFactor: 'PHONE' });
    expect(data).toMatchObject({
      scope: 'url',
      collectionPeriod: { first: '2026-11-20', last: '2026-12-17' },
      metrics: {
        lcp: { p75: 2730, rating: 'needs-improvement', distribution: [0.71, 0.19, 0.1] },
        cls: { p75: 0.05, rating: 'good' },
        inp: { p75: 180, rating: 'good' },
      },
    });
    expect(data?.metrics.ttfb).toBeUndefined();
  });

  it('falls back to the origin when the URL has no data, and to null when neither has', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(404, { error: { message: 'chrome ux report data not found' } }))
      .mockResolvedValueOnce(json(200, RECORD));
    const data = await fetchFieldData('https://shop.example/products/x', 'desktop', 'k', fetchImpl);
    expect(data?.scope).toBe('origin');
    expect(data?.key).toBe('https://shop.example');
    expect(JSON.parse((fetchImpl.mock.calls[1] as [string, RequestInit])[1].body as string)).toMatchObject({
      origin: 'https://shop.example',
      formFactor: 'DESKTOP',
    });

    const none = vi.fn(() => Promise.resolve(json(404, {})));
    expect(await fetchFieldData('https://tiny.example/', 'mobile', 'k', none)).toBeNull();
  });

  it('reports API errors without the key', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(json(400, { error: { message: 'API key not valid. Please pass a valid API key.' } })),
    );
    const error = await fetchFieldData('https://shop.example/', 'mobile', 'secret-key', fetchImpl).catch(
      (caught: unknown) => caught as Error,
    );
    expect((error as Error).message).toContain('CrUX API: API key not valid');
    expect((error as Error).message).not.toContain('secret-key');
  });
});
