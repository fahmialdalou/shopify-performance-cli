# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [0.1.0] - 2026-12-20

### Added

- `shopperf audit`: Lighthouse lab runs with per-metric median, min and max; mobile and desktop presets.
- CrUX field data (`--field`) with URL-to-origin fallback, collection period and good / needs-improvement / poor distribution.
- Diagnostics: LCP element, phases and discovery problems; render-blocking requests; third parties; layout shifts and unsized images; requests grouped by Shopify source; Lighthouse opportunities.
- Budgets for lab and field metrics, with exit code 1 when exceeded; unmeasured metrics are reported as not checked.
- Lab ratings with Lighthouse's own mobile and desktop scoring points.
- Partial reports: a page that cannot be audited is listed under `failures` while the others are still measured; redirects and Lighthouse warnings are shown as notices.
- `shopperf compare` with noise rules (minimum effect and robust run-to-run spread) and `--fail-on-regression`; refuses reports from different devices or throttling.
- Terminal, JSON (schema version 1) and self-contained HTML reports.
- Local fixture storefront, Docker image and Compose setup.
