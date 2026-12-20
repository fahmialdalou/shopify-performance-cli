# 1. Lighthouse for lab data, the Chrome UX Report for field data

Status: accepted

## Context

Performance work on Shopify themes needs two answers: "why is this page slow and did my change help?" and "what do customers experience?". One tool cannot give both. Synthetic tests are controlled and explain causes; real-user data is what customers and Google's page experience signals see, but it lags by weeks and needs traffic.

Alternatives for lab data: WebPageTest (better waterfalls, but a hosted service or a heavy private instance), raw Playwright tracing (full control, but every metric reimplemented). For field data: a RUM snippet in the theme (precise, but needs deployment and storage) or PageSpeed Insights (wraps the same CrUX data with stricter quotas).

## Decision

Lighthouse, driven locally through chrome-launcher, for lab data; the CrUX API for field data. They are reported in separate, labelled sections, budgets name the source of each limit, and INP is never presented as a lab metric (TBT is labelled as its proxy).

## Consequences

- No account, service or theme change is needed for lab data; field data needs only a free API key.
- Lab numbers vary by machine; the report states the conditions, and `compare` only trusts differences that pass the noise rules (ADR 2).
- Pages with little traffic have no field data, or only origin-level data; the report says which.
