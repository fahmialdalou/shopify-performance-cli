# Contributing

## Setup and checks

```bash
pnpm install
pnpm exec playwright-core install chromium
pnpm format:check && pnpm lint && pnpm typecheck
pnpm test        # unit tests, no browser
pnpm test:e2e    # real Lighthouse against the fixture storefront
```

## Ground rules

- Never blur lab and field data. A new metric goes into `LAB_METRICS` or `FIELD_METRICS`, is labelled with its source everywhere it appears, and gets a budget key in the right section.
- Read Lighthouse results through `src/lhr.ts` and parse `details` defensively. When you depend on a new audit, add it to `tests/fixtures/lhr-before.json` from a real run, not by hand.
- Numbers in docs and screenshots come from running the tool (`pnpm screenshots`). Do not edit them by hand.
- Changing `MIN_EFFECT`, the comparison rules, or the report schema changes results for existing users: note it in `CHANGELOG.md`; schema changes bump `schemaVersion`.
- The HTML report stays one file with no scripts and no external requests, and escapes everything that comes from the audited page.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/), semantic versioning, `CHANGELOG.md` updated in the same pull request.
