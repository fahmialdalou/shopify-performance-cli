# 2. A change is real only beyond a minimum effect and the run-to-run spread

Status: accepted (revised before 0.1.0)

## Context

Lighthouse results vary between runs of the same page: network timing, CPU contention, and third-party responses all move. A comparison that reports every difference turns noise into "regressions" and teaches people to ignore the tool.

Statistical tests (Mann-Whitney U, bootstrap intervals) are the rigorous answer but need more runs than people will wait for in a pull request, and produce p-values nobody reads there.

The first design required the min–max ranges of the two sides not to overlap. Review showed two problems. A min–max range only widens as runs are added, so more runs made real changes harder to detect: one outlier hid a 300 ms LCP improvement at 5 runs that was detected at 3. And with exactly 3 runs per side, two samples of the same page fail to overlap 10% of the time.

## Decision

A metric is improved or regressed only if:

1. its median moved by at least a fixed minimum effect (LCP 150 ms, FCP 100 ms, TBT 50 ms, Speed Index 200 ms, CLS 0.02, score 3 points), chosen near the smallest change worth acting on; and
2. with 3 or more runs per side, the move is larger than `NOISE_FACTOR` (2) robust standard deviations of the noisier side, where the robust standard deviation is 1.4826 × the median absolute deviation (MAD).

The MAD does not grow with the number of runs and is barely moved by a single outlier, so more runs make verdicts more reliable, as users expect. Both checks use a small epsilon against floating-point error.

With fewer than 3 runs only rule 1 applies, and the comparison says so. Reports from different devices or throttling are refused; a Lighthouse version difference is a warning. A metric missing on either side is `unknown`. Field data is shown but never judged, because it covers the previous 28 days.

## Consequences

- Still a heuristic, documented as one: it is not a significance test and gives no error rate.
- Simple enough to explain in one sentence in a review.
- The thresholds are constants in `src/compare.ts`; changing them changes verdicts and is a minor version bump.
