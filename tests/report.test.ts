import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareReports } from '../src/compare.js';
import { renderAuditHtml, renderComparisonHtml } from '../src/report/html.js';
import { formatAudit } from '../src/report/terminal.js';
import { run, type Io } from '../src/run.js';
import { lhrBefore, lhrWith, page, report } from './helpers.js';

describe('HTML report', () => {
  it('escapes page-controlled text and labels lab and field data', () => {
    const lhr = lhrBefore();
    const breakdown = lhr.audits['lcp-breakdown-insight'];
    const nodeItem = breakdown?.details?.items?.find((item) => (item as { type?: string }).type === 'node') as {
      snippet: string;
    };
    nodeItem.snippet = '<img src=x onerror=alert(1)>';
    const html = renderAuditHtml(
      report([page([lhr], { status: 'no-data' }, 'https://shop.example/?q=<script>alert(1)</script>')]),
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('<span class="badge lab">Lab</span>');
    expect(html).toContain('<span class="badge field">Field</span>');
    expect(html).toContain('no data for this URL or its origin');
    expect(html).toContain('INP needs real interactions and exists only in field data');
    expect(html).not.toMatch(/<(link|script)\b/);
  });

  it('renders a comparison with verdicts', () => {
    const before = report([page([lhrWith({ lcp: 4000 }), lhrWith({ lcp: 4100 }), lhrWith({ lcp: 4200 })])]);
    const after = report([page([lhrWith({ lcp: 2000 }), lhrWith({ lcp: 2100 }), lhrWith({ lcp: 2200 })])]);
    const html = renderComparisonHtml(compareReports(before, after), '0.1.0');
    expect(html).toContain('<span class="improved">improved</span>');
    expect(html).toContain('No regressions beyond noise.');
  });

  it('prints the terminal report without colour codes unless asked', () => {
    const text = formatAudit(report([page([lhrBefore()])]));
    expect(text).toContain('LAB  synthetic load: mobile, simulated 150 ms RTT');
    expect(text).toContain('FIELD  not requested');
    expect(text).not.toContain('\u001b[');
  });
});

function io(env: NodeJS.ProcessEnv = {}): Io & { output: string[]; errors: string[] } {
  const output: string[] = [];
  const errors: string[] = [];
  return { out: (text) => output.push(text), err: (text) => errors.push(text), color: false, env, output, errors };
}

describe('CLI', () => {
  it.each([
    [['audit', 'not-a-url'], /Not a URL/],
    [['audit', 'ftp://shop.example/'], /Only http and https/],
    [['audit', 'https://shop.example/', '--runs', '0'], /--runs must be/],
    [['audit', 'https://shop.example/', '--field'], /CRUX_API_KEY/],
    [['audit', 'https://shop.example/', '--device', 'tablet'], /Allowed choices are mobile, desktop/],
    [['compare', '/nope/a.json', '/nope/b.json'], /Could not read \/nope\/a\.json/],
    [['audit', 'https://shop.example/', '--chrome-path', '/nope/chrome'], /No Chrome at \/nope\/chrome/],
  ])('exits 2 for %j', async (args, message) => {
    const target = io();
    expect(await run(args, target)).toBe(2);
    expect(target.errors.join('\n')).toMatch(message);
  });

  it('compares saved reports and fails on regression only when asked', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'shopperf-'));
    const fast = report([page([lhrWith({ lcp: 2000 }), lhrWith({ lcp: 2050 }), lhrWith({ lcp: 2100 })])]);
    const slow = report([page([lhrWith({ lcp: 3000 }), lhrWith({ lcp: 3050 }), lhrWith({ lcp: 3100 })])]);
    await writeFile(path.join(dir, 'fast.json'), JSON.stringify(fast));
    await writeFile(path.join(dir, 'slow.json'), JSON.stringify(slow));
    const args = [
      'compare',
      path.join(dir, 'fast.json'),
      path.join(dir, 'slow.json'),
      '--json',
      path.join(dir, 'out', 'c.json'),
    ];
    const target = io();
    expect(await run(args, target)).toBe(0);
    expect(target.output.join('\n')).toMatch(/Largest Contentful Paint\s+2\.05 s\s+3\.05 s\s+\+1\.00 s\s+regressed/);
    expect(await run([...args, '--fail-on-regression'], io())).toBe(1);
    expect(JSON.parse(await readFile(path.join(dir, 'out', 'c.json'), 'utf8')).regressions).toBeGreaterThan(0);
  });

  it('rejects a JSON file that is not a shopperf report', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'shopperf-'));
    await writeFile(path.join(dir, 'x.json'), '{"lighthouseVersion":"13"}');
    const target = io();
    expect(await run(['compare', path.join(dir, 'x.json'), path.join(dir, 'x.json')], target)).toBe(2);
    expect(target.errors.join('')).toContain('is not a shopperf JSON report');
  });

  it('rejects a shopperf report with a malformed page', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'shopperf-'));
    const broken = { ...report([page([lhrBefore()])]), pages: [{ url: 'https://shop.example/', lab: {} }] };
    await writeFile(path.join(dir, 'b.json'), JSON.stringify(broken));
    const target = io();
    expect(await run(['compare', path.join(dir, 'b.json'), path.join(dir, 'b.json')], target)).toBe(2);
    expect(target.errors.join('')).toContain('page 1 is malformed');
  });
});

describe('notices and failures', () => {
  it('shows redirects, warnings and failed pages in both reports, escaped', () => {
    const entry = { ...page([lhrBefore()]), notices: ['Redirected to https://shop.example/password<script>'] };
    const withFailure = { ...report([entry]), failures: [{ url: 'https://shop.example/gone', error: 'HTTP 404' }] };
    const html = renderAuditHtml(withFailure);
    expect(html).toContain('Redirected to https://shop.example/password&lt;script&gt;');
    expect(html).toContain('Could not audit https://shop.example/gone: HTTP 404');
    const text = formatAudit(withFailure);
    expect(text).toContain('! Redirected to');
    expect(text).toContain('✗ https://shop.example/gone: HTTP 404');
  });
});
