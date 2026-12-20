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

`summarize` computes the **median, min and max per metric**. Medians of different metrics can come from different runs; that is deliberate, because a single "median run" (Lighthouse's own helper picks one by FCP and TTI) can still carry an outlier LCP. Diagnostics, which need one coherent run, come from `representativeRun`: the run whose LCP is closest to the median.

## Reading Lighthouse

Lighthouse's TypeScript types are internal and change between majors. `lhr.ts` declares only the fields shopperf reads, and `diagnostics.ts` parses audit `details` defensively (a missing or reshaped audit yields an empty list, not a crash). Unit tests run against a trimmed real Lighthouse 13.9.1 result of the fixture page (`tests/fixtures/lhr-before.json`), so a Lighthouse upgrade that changes these shapes fails tests rather than silently emptying the report.

Diagnostics use Lighthouse 13's insight audits: `lcp-breakdown-insight` (LCP element and phases), `lcp-discovery-insight` (lazy loading, fetchpriority, discoverability), `render-blocking-insight`, `third-parties-insight`, `cls-culprits-insight`, plus `unsized-images` and `network-requests`.

`third-parties-insight` groups requests by registrable domain. For hosts without one (an IP, a container name) it can list the page's own files as third parties, so an entity is kept only if at least one of its requests is on another host. The Docker Compose run surfaced this.

## Shopify request classes

`classifyRequest(url, pageUrl)` groups requests by URL convention:

| Class                 | Rule                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| Document              | the page itself                                                                                                 |
| Theme assets          | same host, `/cdn/shop/t/…`                                                                                      |
| Store files and media | same host `/cdn/shop/files/…` or `/cdn/shop/products/…`; `cdn.shopify.com/s/files/…`                            |
| Shopify platform      | same host `/cdn/shopifycloud/…`; other `cdn.shopify.com` paths                                                  |
| App embeds and blocks | `cdn.shopify.com/extensions/…`                                                                                  |
| App proxy             | same host, first path segment `apps`, `a`, `community` or `tools` (the prefixes Shopify allows for app proxies) |
| Third-party           | any other host                                                                                                  |

It is a heuristic and the report says so. A page counts as a Shopify storefront when any request falls into a Shopify-hosted class.

## Field data

`fetchFieldData` posts to `records:queryRecord` with `url`, the form factor (`PHONE` or `DESKTOP`) and the five metrics. A 404 means "not enough data"; it retries with `origin`, then returns null. p75 values arrive as numbers, except CLS, which arrives as a string and is parsed. The first three histogram bins of each Core Web Vital are its good / needs-improvement / poor shares. Errors carry the API's message, never the request URL (which contains the key).

## Budgets and comparison

Budgets check lab medians and field p75s. A field limit without field data is `passed: null` ("not checked"), never `true`.

`compareReports` pairs pages by position and applies two rules before calling a change real: a minimum effect per metric, and, with at least 3 runs per side, non-overlapping ranges. See [ADR 2](decisions/0002-noise-rules-for-comparison.md).

## Report schema

The JSON report is the contract between `audit` and `compare` (and anything else a team builds). It carries `schemaVersion: 1`; `compare` refuses other versions and files that are not shopperf reports.

```text
Report { schemaVersion, tool { name, version }, createdAt, device, pages[] }
PageReport { url, finalUrl, lab, field, diagnostics, budget[] }
lab    { runs, metrics { score|lcp|cls|tbt|fcp|si: { median, min, max, values[] } }, lighthouseVersion, userAgent, throttling, warnings[] }
field  { status: 'ok', data } | { status: 'not-requested' } | { status: 'no-data' } | { status: 'error', message }
```

## HTML report

One file with inline CSS, no scripts, no external requests, light and dark themes via `prefers-color-scheme`. Every value that comes from the audited page (URLs, HTML snippets, selectors) is escaped; a test feeds it `<script>` and `onerror` payloads.

## Failure modes

| Situation                                | Behaviour                                          |
| ---------------------------------------- | -------------------------------------------------- |
| Chrome not found / fails to start        | Exit 2 with chrome-launcher's message              |
| Page fails to load (DNS, no paint)       | Exit 2 with Lighthouse's runtime error             |
| CrUX API error (bad key, quota)          | Audit completes; field section shows the error     |
| No CrUX data                             | Field section says so; field budgets "not checked" |
| Invalid budget, URL, run count or report | Exit 2 listing the problem(s)                      |
