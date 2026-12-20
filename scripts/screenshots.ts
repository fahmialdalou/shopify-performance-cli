import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { run } from '../src/run.js';
import { startFixture } from '../tests/fixtures/server.js';

/** Runs real audits of the fixture storefront and captures the generated HTML reports. */
const out = path.resolve(import.meta.dirname, '..', 'docs', 'screenshots');
await mkdir(out, { recursive: true });
const work = await mkdtemp(path.join(tmpdir(), 'shopperf-shots-'));
const fixture = await startFixture();
const io = { out: () => undefined, err: (text: string) => process.stderr.write(`${text}\n`), color: false, env: {} };
const file = (name: string) => path.join(work, name);
const budget = path.resolve(import.meta.dirname, '..', 'tests', 'fixtures', 'budget.json');

try {
  await run(
    [
      'audit',
      `${fixture.origin}/before`,
      '--runs',
      '3',
      '--budget',
      budget,
      '--json',
      file('before.json'),
      '--html',
      file('before.html'),
    ],
    io,
  );
  await run(
    [
      'audit',
      `${fixture.origin}/after`,
      '--runs',
      '3',
      '--budget',
      budget,
      '--json',
      file('after.json'),
      '--html',
      file('after.html'),
    ],
    io,
  );
  await run(['compare', file('before.json'), file('after.json'), '--html', file('compare.html')], io);

  const browser = await chromium.launch();
  const shots: Array<[string, string, 'light' | 'dark']> = [
    ['before.html', 'audit-report.png', 'light'],
    ['compare.html', 'compare-report.png', 'light'],
    ['after.html', 'audit-report-dark.png', 'dark'],
  ];
  for (const [source, target, colorScheme] of shots) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2, colorScheme });
    await page.goto(`file://${file(source)}`);
    await page.screenshot({ path: path.join(out, target), fullPage: true });
    await page.close();
  }
  await browser.close();
  process.stdout.write(`Screenshots written to ${out}\n`);
} finally {
  await fixture.close();
}
