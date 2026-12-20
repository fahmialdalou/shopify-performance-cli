# Architecture

shopperf is a thin, opinionated layer over Lighthouse. Lighthouse does the measuring; shopperf decides how many times, how to summarise, what to show a Shopify developer, and when a difference is real.

```mermaid
flowchart TB
  run["run.ts<br/>commander, exit codes"] --> audit["audit.ts<br/>orchestration"]
  run --> compare["compare.ts"]
  audit --> lab["lab.ts<br/>chrome-launcher + Lighthouse,<br/>summarize, representativeRun"]
  audit --> field["field.ts<br/>CrUX queryRecord"]
  audit --> diag["diagnostics.ts<br/>reads insight audits"]
  diag --> shopify["shopify.ts<br/>request classes"]
  audit --> budget["budget.ts"]
  lab --> lhr["lhr.ts<br/>narrow LHR view"]
  diag --> lhr
  run --> reports["report/<br/>model, terminal, html"]
```

## Measuring

`withChrome` starts one headless Chrome per `audit` with chrome-launcher and passes its debugging port to Lighthouse for every run, so runs do not pay Chrome's start-up cost. The binary is `--chrome-path`, `CHROME_PATH`, or `playwright-core`'s Chromium; `SHOPPERF_CHROME_FLAGS` adds flags (used by the Docker image).

Each run is a cold navigation: Lighthouse resets storage between runs by default. Only the performance category is collected. Mobile uses Lighthouse's default config (simulated throttling: 150 ms RTT, 1.6 Mbps, 4× CPU slowdown); desktop uses Lighthouse's `desktopConfig`. A result with a `runtimeError` (DNS failure, no paint) fails the audit instead of producing zeros.

## Summarising

`summarize` computes the **median, min, max and median absolute deviation per metric**. A metric that no run produced (Lighthouse leaves the score null when an audit errors) is `null`, never NaN or zero, and is reported as "not measured" everywhere downstream: ratings, budgets (`passed: null`) and comparisons (`unknown`). Medians of different metrics can come from different runs; that is deliberate, because a single "median run" (Lighthouse's own helper picks one by FCP and TTI) can still carry an outlier LCP. Diagnostics, which need one coherent run, come from `representativeRun`: the run whose LCP is closest to the median.

## Reading Lighthouse

Lighthouse's TypeScript types are internal and change between majors. `lhr.ts` declares only the fields shopperf reads, and `diagnostics.ts` parses audit `details` defensively (a missing or reshaped audit yields an empty list, not a crash). Unit tests run against a trimmed real Lighthouse 13.9.1 result of the fixture page (`tests/fixtures/lhr-before.json`). That file does not change when Lighthouse is upgraded; the end-to-end tests do: they run the installed Lighthouse and assert that every diagnostics field (LCP element and phases, discovery issues, render-blocking, third parties, layout shifts, unsized images, request groups, opportunities) is non-empty for the slow fixture page. A Lighthouse upgrade that renames or reshapes an audit fails them rather than silently emptying the report.

Diagnostics use Lighthouse 13's insight audits: `lcp-breakdown-insight` (LCP element and phases), `lcp-discovery-insight` (lazy loading, fetchpriority, discoverability), `render-blocking-insight`, `third-parties-insight`, `cls-culprits-insight`, plus `unsized-images` and `network-requests`.

`third-parties-insight` groups requests by registrable domain. For hosts without one (an IP, a container name) it can list the page's own files as third parties, so an entity is kept only if at least one of its requests is on another host. The Docker Compose run surfaced this.

## Shopify request classes

`classifyRequest(url, pageUrl)` groups requests by URL convention:

| Class                 | Rule                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| Document              | the page itself (same path and query; `?section_id=` requests are not)                                          |
| Theme assets          | same host, `/cdn/shop/t/…`                                                                                      |
| Store files and media | same host `/cdn/shop/…` outside `/cdn/shop/t/` (files, products, collections); `cdn.shopify.com/s/files/…`      |
| Shopify platform      | same host `/cdn/shopifycloud/…` or `/cdn/fonts/…` (`font_url`); other `cdn.shopify.com` paths                   |
| App embeds and blocks | `cdn.shopify.com/extensions/…`                                                                                  |
| App proxy             | same host, first path segment `apps`, `a`, `community` or `tools` (the prefixes Shopify allows for app proxies) |
| Third-party           | any other host                                                                                                  |

It is a heuristic and the report says so. Paths are added only when Shopify's documentation shows them (`font_url` and `collection_img_url` output, for example); other platform requests on the store's own host appear as other first-party. A page counts as a Shopify storefront when any request falls into a Shopify-hosted class.

## Field data

`fetchFieldData` posts to `records:queryRecord` with `url`, the form factor (`PHONE` or `DESKTOP`) and the five metrics. A 404 means "not enough data"; it retries with `origin`, then returns null. p75 values arrive as numbers, except CLS, which arrives as a string and is parsed. The first three histogram bins of each Core Web Vital are its good / needs-improvement / poor shares. Errors carry the API's message, never the request URL (which contains the key).

## Budgets and comparison

Budgets check lab medians and field p75s. A field limit without field data is `passed: null` ("not checked"), never `true`.

`compareReports` pairs pages by position (warning when their paths differ) and applies two rules before calling a change real: a minimum effect per metric, and, with at least 3 runs per side, a move larger than twice the robust standard deviation (1.4826 × MAD) of the noisier side. Both use a small epsilon, so a score change of exactly 3 points is not lost to floating-point error. It refuses reports from different devices or throttling, or with failed pages. See [ADR 2](decisions/0002-noise-rules-for-comparison.md).

## Report schema

The JSON report is the contract between `audit` and `compare` (and anything else a team builds). It carries `schemaVersion: 1`; `compare` refuses other versions, files that are not shopperf reports, and reports whose pages lack the fields it reads.

```text
Report { schemaVersion, tool { name, version }, createdAt, device, pages[], failures[{ url, error }] }
PageReport { url, finalUrl, notices[], lab, field, diagnostics, budget[] }
lab    { runs, metrics { score|lcp|cls|tbt|fcp|si: { median, min, max, mad (all null if never measured), values[] } }, lighthouseVersion, userAgent, throttling, warnings[] }
field  { status: 'ok', data } | { status: 'not-requested' } | { status: 'no-data' } | { status: 'error', message }
```

## HTML report

One file with inline CSS, no scripts, no external requests, light and dark themes via `prefers-color-scheme`. Every value that comes from the audited page (URLs, HTML snippets, selectors) is escaped; a test feeds it `<script>` and `onerror` payloads.

## Failure modes

| Situation                                 | Behaviour                                                       |
| ----------------------------------------- | --------------------------------------------------------------- |
| Chrome not found                          | Exit 2 naming the path and how to install Playwright's Chromium |
| Chrome fails to start                     | Exit 2 with chrome-launcher's message                           |
| Page fails to load (DNS, no paint, error) | Recorded in `failures`; other pages still audited; exit 2       |
| Redirect, Lighthouse warning              | Shown as a notice above the page's numbers                      |
| A metric missing in every run             | "not measured"; budget not checked; comparison `unknown`        |
| CrUX API error (bad key, quota)           | Audit completes; field section shows the error                  |
| No CrUX data                              | Field section says so; field budgets "not checked"              |
| Invalid budget, URL, run count or report  | Exit 2 listing the problem(s)                                   |
