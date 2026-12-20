import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Command, CommanderError, Option } from 'commander';
import { audit } from './audit.js';
import { loadBudget } from './budget.js';
import { compareReports } from './compare.js';
import type { Device } from './lab.js';
import { renderAuditHtml, renderComparisonHtml } from './report/html.js';
import { budgetFailed, parseReport } from './report/model.js';
import { formatAudit, formatComparison } from './report/terminal.js';

export const VERSION = '0.1.0';

export type Io = {
  out: (text: string) => void;
  err: (text: string) => void;
  color: boolean;
  env: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
};

async function write(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(file, content);
}

function parseRuns(value: string): number {
  const runs = Number(value);
  if (!Number.isInteger(runs) || runs < 1 || runs > 20) throw new Error('--runs must be a whole number from 1 to 20');
  return runs;
}

function parseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Not a URL: ${value} (include https://)`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error(`Only http and https URLs can be audited: ${value}`);
  return url.href;
}

/** Exit codes: 0 ok, 1 budget exceeded or regression found, 2 usage or runtime error. */
export async function run(argv: string[], io: Io): Promise<number> {
  let exitCode = 0;
  const program = new Command()
    .name('shopperf')
    .description(
      'Core Web Vitals for Shopify storefronts: Lighthouse lab runs, CrUX field data, budgets and before/after comparison.',
    )
    .version(VERSION)
    .exitOverride()
    .configureOutput({ writeOut: (text) => io.out(text.trimEnd()), writeErr: (text) => io.err(text.trimEnd()) });

  program
    .command('audit')
    .description('Measure one or more pages')
    .argument('<urls...>', 'pages to audit, e.g. the home, a collection and a product page')
    .option('-n, --runs <n>', 'Lighthouse runs per page; metrics are the median', parseRuns, 3)
    .addOption(
      new Option('-d, --device <device>', 'form factor and throttling preset')
        .choices(['mobile', 'desktop'])
        .default('mobile'),
    )
    .option('--field', 'add CrUX field data (needs CRUX_API_KEY)', false)
    .option('-b, --budget <file>', 'JSON budget; exit 1 when it is exceeded')
    .option('--json <file>', 'write the JSON report (input for compare)')
    .option('--html <file>', 'write a self-contained HTML report')
    .option('--chrome-path <path>', 'Chrome or Chromium to use (default: CHROME_PATH, then Playwright Chromium)')
    .option('-q, --quiet', 'no progress or terminal report', false)
    .action(
      async (
        urls: string[],
        options: {
          runs: number;
          device: Device;
          field: boolean;
          budget?: string;
          json?: string;
          html?: string;
          chromePath?: string;
          quiet: boolean;
        },
      ) => {
        const targets = urls.map(parseUrl);
        const cruxKey = io.env['CRUX_API_KEY'];
        if (options.field && !cruxKey) throw new Error('--field needs a Chrome UX Report API key in CRUX_API_KEY');
        const budget = options.budget ? await loadBudget(options.budget) : undefined;
        const report = await audit(targets, {
          runs: options.runs,
          device: options.device,
          budget,
          cruxKey: options.field ? cruxKey : undefined,
          chromePath: options.chromePath,
          chromeFlags: (io.env['SHOPPERF_CHROME_FLAGS'] ?? '').split(/\s+/).filter(Boolean),
          version: VERSION,
          ...(io.fetch ? { fetch: io.fetch } : {}),
          onProgress: options.quiet ? undefined : (message) => io.err(`  measuring ${message}`),
        });
        if (options.json) await write(options.json, `${JSON.stringify(report, null, 2)}\n`);
        if (options.html) await write(options.html, renderAuditHtml(report));
        if (!options.quiet) io.out(formatAudit(report, io.color));
        if (budgetFailed(report)) exitCode = 1;
        if (report.failures.length > 0) {
          if (options.quiet)
            for (const failure of report.failures) io.err(`shopperf: could not audit ${failure.url}: ${failure.error}`);
          exitCode = 2;
        }
      },
    );

  program
    .command('compare')
    .description('Compare two JSON reports of the same pages, e.g. the live theme and a preview')
    .argument('<before>', 'JSON report from audit --json')
    .argument('<after>', 'JSON report from audit --json')
    .option('--json <file>', 'write the comparison as JSON')
    .option('--html <file>', 'write a self-contained HTML comparison')
    .option('--fail-on-regression', 'exit 1 when any lab metric regressed beyond noise', false)
    .action(
      async (
        beforeFile: string,
        afterFile: string,
        options: { json?: string; html?: string; failOnRegression: boolean },
      ) => {
        const read = async (file: string) => {
          let raw: unknown;
          try {
            raw = JSON.parse(await readFile(file, 'utf8'));
          } catch (error) {
            throw new Error(`Could not read ${file}: ${(error as Error).message}`, { cause: error });
          }
          return parseReport(raw, file);
        };
        const comparison = compareReports(await read(beforeFile), await read(afterFile));
        if (options.json) await write(options.json, `${JSON.stringify(comparison, null, 2)}\n`);
        if (options.html) await write(options.html, renderComparisonHtml(comparison, VERSION));
        io.out(formatComparison(comparison, io.color));
        if (options.failOnRegression && comparison.regressions > 0) exitCode = 1;
      },
    );

  try {
    await program.parseAsync(argv, { from: 'user' });
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.code === 'commander.helpDisplayed' || error.code === 'commander.version' || error.exitCode === 0
        ? 0
        : 2;
    }
    io.err(`shopperf: ${(error as Error).message}`);
    return 2;
  }
  return exitCode;
}
