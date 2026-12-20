# 2. A change is real only beyond a minimum effect and outside the run ranges

Status: accepted

## Context

Lighthouse results vary between runs of the same page: network timing, CPU contention, and third-party responses all move. A comparison that reports every difference turns noise into "regressions" and teaches people to ignore the tool.

Statistical tests (Mann-Whitney U, bootstrap intervals) are the rigorous answer but need more runs than people will wait for, and produce p-values nobody reads in a pull request.

## Decision

A metric is improved or regressed only if:

1. its median moved by at least a fixed minimum effect (LCP 150 ms, FCP 100 ms, TBT 50 ms, Speed Index 200 ms, CLS 0.02, score 3 points), chosen near the smallest change worth acting on; and
2. with 3 or more runs per side, the min–max ranges of the two sides do not overlap.

With fewer than 3 runs only rule 1 applies, and the comparison says so. Device, Lighthouse version and throttling mismatches produce warnings. Field data is shown but never judged, because it covers the previous 28 days.

## Consequences

- Conservative: a small real improvement with noisy runs is reported as "within noise". More runs narrow the ranges.
- Simple enough to explain in one sentence in a review.
- The thresholds are constants in `src/compare.ts`; changing them changes verdicts and is a minor version bump.
