# Security policy

## Reporting

Report vulnerabilities privately through [GitHub security advisories](https://github.com/fahmialdalou/shopify-performance-cli/security/advisories/new), not in a public issue. I aim to reply within a week.

## What shopperf does

- Loads the URLs you give it in a local headless Chrome. Audited pages run their JavaScript as in any browser. Chrome's sandbox is on by default; the Docker image turns it off (`--no-sandbox`) because Docker's default seccomp profile blocks it, and relies on the container instead. Do not set `SHOPPERF_CHROME_FLAGS="--no-sandbox"` outside a container.
- With `--field`, sends the audited URL (and its origin) and `CRUX_API_KEY` to `chromeuxreport.googleapis.com`. Nothing else leaves the machine. The key is read from the environment, never from a flag (so it stays out of shell history and process lists), and is not printed in errors.
- Writes only the report files you name.
- The HTML report escapes all page-derived text and contains no scripts.

Treat reports of a password-protected or pre-launch store as confidential: they contain URLs and HTML snippets of the page.

## Supported versions

Only the latest release receives fixes.
