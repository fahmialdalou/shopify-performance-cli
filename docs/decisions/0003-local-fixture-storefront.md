# 3. Test against a local fixture storefront, not a real store

Status: accepted

## Context

End-to-end tests and screenshots need pages with known problems and known fixes. Real stores change, rate-limit, sit behind passwords, and belong to someone; recording numbers from a client's store in a public repository is not acceptable.

## Decision

`tests/fixtures/server.ts` serves a product page in two versions on 127.0.0.1, with Shopify-style asset paths (`/cdn/shop/t/…`, `/cdn/shop/files/…`) and a "third-party app" served from `localhost` (a different host). `/before` has a lazy-loaded unsized hero, a synchronous app script and blocking CSS; `/after` fixes them. Images are generated PNGs, so the repository holds no third-party media.

E2E tests and `pnpm screenshots` run real Lighthouse against it. Unit tests use a trimmed real Lighthouse result of the same page.

## Consequences

- Tests and screenshots are reproducible offline, and every number in the README comes from running the tool.
- The fixture is not a real theme: it has no Liquid, no app ecosystem and almost no JavaScript. It demonstrates the tool, not Shopify's performance.
