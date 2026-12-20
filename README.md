# shopperf

Core Web Vitals for Shopify storefronts, from the command line: Lighthouse lab runs, real-user field data from the Chrome UX Report, performance budgets that fail a build, and before/after comparisons that tell a real change from run-to-run noise.

![HTML report of a slow product page](docs/screenshots/audit-report.png)

## Lab data and field data are different things

Most performance arguments in a theme project come from mixing these up. shopperf keeps them apart everywhere: separate sections, separate labels, separate budget entries.

|               | Lab (Lighthouse)                                                                                   | Field (Chrome UX Report)                                                     |
| ------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| What it is    | Synthetic page loads on this machine (median of N runs), with simulated network and CPU throttling | 75th percentile of real Chrome users over the previous 28 days               |
| Good for      | Finding causes, comparing a change before it ships, gating CI                                      | Knowing what customers actually get; Google's page experience signals use it |
| Not good for  | Claiming "customers see 2.4 s"                                                                     | Judging a deploy from last week, or any page without enough traffic          |
| Metrics       | LCP, CLS, TBT, FCP, Speed Index, Performance score                                                 | LCP, INP, CLS, FCP, TTFB                                                     |
| Interactivity | **TBT**, a proxy: INP needs real interactions and cannot be measured in a lab                      | **INP**                                                                      |

Field ratings use the Core Web Vitals thresholds (LCP 2.5 s / 4 s, INP 200 ms / 500 ms, CLS 0.1 / 0.25). Lab ratings use Lighthouse's own scoring points for the device, so a rating never contradicts the score beside it: on mobile they match the Core Web Vitals for LCP, FCP and CLS; on desktop they are stricter (LCP 1.2 s / 2.4 s).

## Quick start

Requires Node.js 22.19 or newer. Lighthouse needs Chrome: shopperf uses `--chrome-path`, then `CHROME_PATH`, then the Chromium that Playwright installs.

```bash
pnpm install
pnpm exec playwright-core install chromium      # once, if you have no Chrome to point at
pnpm build

node dist/cli.js audit https://your-store.example/ https://your-store.example/products/some-product
```

Audit the templates that matter (home, a collection, a product, the cart) rather than only the home page; their problems differ.

### Try it without a store

The repository includes a small local storefront with two versions of a product page. `/before` has problems themes commonly ship with: a lazy-loaded hero image with no dimensions, a synchronous app script in `<head>`, render-blocking CSS, an announcement bar injected after load. `/after` fixes them and also serves a smaller, correctly sized hero image (720×400 instead of 1800×1000), so part of its LCP gain comes from fewer bytes.

```bash
pnpm fixture                                     # http://127.0.0.1:4600/before and /after
pnpm shopperf audit http://127.0.0.1:4600/before --budget tests/fixtures/budget.json --json before.json
pnpm shopperf audit http://127.0.0.1:4600/after --json after.json
pnpm shopperf compare before.json after.json --html compare.html
```

Real output from that comparison (3 runs each, Apple M4 laptop). The warning is expected here: the demo pairs two different paths on purpose.

```text
! Page 1 has different paths (/before and /after); pages are paired by position.

http://127.0.0.1:4600/before  →  http://127.0.0.1:4600/after
  LAB (median)                 before     after     change
  Performance score                74        97        +23  improved
  Largest Contentful Paint     5.68 s    2.40 s    −3.28 s  improved
  Cumulative Layout Shift       0.091     0.055     −0.036  improved
  Total Blocking Time            0 ms      0 ms      ±0 ms  within noise
  First Contentful Paint       2.51 s    608 ms    −1.90 s  improved
  Speed Index                  2.51 s    608 ms    −1.90 s  improved

No regressions beyond noise.
```

The fixture also shows a trap worth knowing. A first version of `/after` loaded the app script with `defer` instead: LCP improved (5.7 s → 3.0 s) but **TBT got worse** (0 → 953 ms). The script's 250 ms long task moved from before first paint, where TBT does not count it, to after. The fix that kept both good was loading the widget only when its section scrolls into view.

## Commands

### `audit <urls...>`

| Option                  | Default  |                                                                         |
| ----------------------- | -------- | ----------------------------------------------------------------------- |
| `-n, --runs <n>`        | `3`      | Lighthouse runs per page; each metric is the median, with min–max shown |
| `-d, --device <device>` | `mobile` | `mobile` (Lighthouse default throttling) or `desktop`                   |
| `--field`               | off      | Add CrUX field data; needs `CRUX_API_KEY`                               |
| `-b, --budget <file>`   |          | Exit 1 when a budget is exceeded                                        |
| `--json <file>`         |          | Machine-readable report, input for `compare`                            |
| `--html <file>`         |          | Self-contained HTML report (no external requests, light and dark)       |
| `--chrome-path <path>`  |          | Chrome or Chromium binary                                               |
| `-q, --quiet`           | off      | No progress or terminal report                                          |

For every page the report shows:

- **Lab metrics** with the conditions they were measured under.
- **Field metrics** with the collection period, whether they describe the URL or (for low-traffic pages) the whole origin, and the share of good / needs-improvement / poor loads.
- **The LCP element**, its load phases (TTFB, load delay, load duration, render delay) and discovery problems such as `loading="lazy"` or a missing `fetchpriority="high"`.
- **Render-blocking requests**, labelled theme asset, app, or third party.
- **Third parties** by main-thread time.
- **Layout shifts** and images without `width`/`height`.
- **Requests grouped by Shopify source**: theme assets (`/cdn/shop/t/…`), store files and product media, Shopify platform scripts, app embeds served from Shopify's CDN, app proxy routes (`/apps`, `/a`, `/community`, `/tools`), other first-party, and third-party.
- Lighthouse's own **opportunities**, ranked by estimated savings.

Diagnostics come from the run whose LCP is closest to the median, so they describe a typical load rather than an outlier. Redirects (for example to a store's password page) and Lighthouse's own warnings are shown above the page's numbers.

### Budgets

```json
{
  "lab": { "score": 0.8, "lcp": 2500, "cls": 0.1, "tbt": 200 },
  "field": { "lcp": 2500, "inp": 200, "cls": 0.1 }
}
```

Times are in milliseconds. Lab limits apply to the median; `score` is a minimum, everything else a maximum. A field limit for a page without field data is reported as **not checked**, never as passed. An invalid budget file is rejected with every problem listed.

### `compare <before.json> <after.json>`

Compares two reports of the same pages, paired by position: the live theme and the unpublished theme's preview URL, or `main` and a pull request build.

A metric counts as **improved** or **regressed** only when:

1. the median moved by at least a minimum effect (LCP 150 ms, FCP 100 ms, TBT 50 ms, Speed Index 200 ms, CLS 0.02, score 3 points), and
2. with 3 or more runs on each side, the move is larger than twice the run-to-run spread of the noisier side (1.4826 × the median absolute deviation, a robust standard deviation). Unlike a min–max range, this spread does not widen as you add runs, and one outlier barely moves it.

Anything else is reported as **within noise**; a metric missing on either side is **not measured**. This is a heuristic for reviewing changes, not a significance test. `compare` refuses reports measured on different devices or throttling, or containing pages that failed, and warns about different Lighthouse versions, paths that differ between paired pages, and fewer than 3 runs. Field data is shown side by side but never gets a verdict: it covers the previous 28 days, so a deploy takes weeks to show up there. Values marked “(origin)” are whole-site data; for a theme preview URL that means the live theme.

`--fail-on-regression` exits 1 when any lab metric regressed.

![Before / after comparison](docs/screenshots/compare-report.png)

### Exit codes

`0` success · `1` budget exceeded, or regression with `--fail-on-regression` · `2` bad arguments, unreadable files, Chrome not found, or a page that could not be audited. When one of several pages fails, the others are still measured and written to the reports, and the failure is listed.

## Field data

```bash
export CRUX_API_KEY=...   # a Google Cloud API key with the Chrome UX Report API enabled
shopperf audit https://your-store.example/ --field
```

shopperf asks the CrUX API for the URL and falls back to the whole origin when the URL has too little traffic; the report says which one you are looking at. The API is free with a quota of 150 queries per minute per Google Cloud project. The key is sent only to `chromeuxreport.googleapis.com` and never printed.

## In CI

```yaml
- run: pnpm exec playwright-core install --with-deps --no-shell chromium
- run: >
    node dist/cli.js audit "$STORE_URL" "$STORE_URL/products/$PRODUCT"
    --runs 5 --budget perf-budget.json --json perf.json --html perf.html
- uses: actions/upload-artifact@<sha> # v7
  if: always()
  with:
    name: performance-report
    path: perf.html
```

Hosted runners are noisy neighbours. Use 5 runs for decisions, compare against a baseline measured in the same job rather than against numbers from your laptop, and keep budgets a little looser than your targets.

## Running in Docker

```bash
docker build -t shopperf .
docker run --rm -v "$PWD/reports:/reports" shopperf audit https://your-store.example/ --html /reports/report.html
docker compose --profile audit run --rm shopperf    # audits the fixture storefront between two containers
```

The image runs as the unprivileged `node` user with Playwright's Chromium. Chrome's own sandbox needs user namespaces, which Docker's default seccomp profile blocks, so the image sets `SHOPPERF_CHROME_FLAGS="--no-sandbox --disable-dev-shm-usage"` and relies on the container as the isolation boundary. Do not use those flags outside a container.

## How it works

```mermaid
flowchart LR
  cli["CLI (commander)"] --> audit
  subgraph audit [audit]
    chrome["chrome-launcher<br/>Playwright Chromium"] --> lh["Lighthouse × N runs"]
    lh --> sum["per-metric median, min, max"]
    lh --> rep["run closest to median LCP"]
    rep --> diag["diagnostics<br/>+ Shopify request classes"]
    crux["CrUX API<br/>URL → origin fallback"]
  end
  sum --> budget["budget check"]
  crux --> budget
  audit --> json["JSON report"]
  audit --> html["HTML report"]
  audit --> term["terminal"]
  json --> compare["compare<br/>min effect + robust spread"]
```

Architecture, the report schema and the reasoning behind the noise rules are in [docs/architecture.md](docs/architecture.md) and the [decision records](docs/decisions).

## Limits

- Lab results depend on the machine. Lighthouse's simulated throttling reduces that but does not remove it; compare like with like.
- One navigation per page, logged out, with an empty cache. Interactions (opening a cart drawer, choosing a variant) are not measured; that needs Lighthouse user flows.
- Password-protected storefronts are measured as their password page; the report flags the redirect.
- The Shopify request grouping follows URL conventions; a custom CDN or a headless storefront shows up as first-party or third-party.
- Field data exists only for pages and origins with enough Chrome traffic.

## Development

```bash
pnpm install
pnpm exec playwright-core install chromium
pnpm format:check && pnpm lint && pnpm typecheck
pnpm test          # 58 unit tests, no browser
pnpm test:e2e      # 4 tests: real Lighthouse runs against the fixture storefront
pnpm screenshots   # re-creates docs/screenshots from real audits of the fixture
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

MIT
