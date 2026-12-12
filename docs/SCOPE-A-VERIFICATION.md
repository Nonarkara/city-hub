# Scope A: planning and searched-city verification

Base: `54a23bf` on `Nonarkara/city-hub:main`. Review only. No merge or deployment authorized.

## Reproducers

| Input | Before | After |
|---|---|---|
| Water demand, 1M / 10M residents | 842,400,000,000 L/day for either | 180M / 1.8B L/day, assumed residential demand; no utility capacity or utilization |
| Waste generated, 1M / 10M residents | 401.5M / 4.015B reported as tonnes/year | 401,500 / 4,015,000 t/year, estimated |
| Waste collected, 85% assumption | Reported as capacity (also 1,000x too large) | 341,275 / 3,412,750 t/year estimated collection; installed capacity unavailable |
| Search result with no area | Scenario threw at 10 ha; zero hectares could produce a non-finite ratio; the Plan ranked fixed air and drainage assumptions | Today and Evidence work; What if? and evidence export carry the missing-area reason; the Plan does not rank local needs |

The Plan excludes unavailable ratios from rankings and reports the number of non-transit systems used in its mean. A city profile is not a utility service-area population. The remaining rows still use the original planning assumptions; this is not validation of the air benchmark, other coefficients, or a claim of observed capacity. Known-city green arithmetic remains conditional on matching boundaries; a missing baseline does not become zero green space.

## Verification ledger

- Before implementation: three new regression tests failed against the base (fixed water quantity, incorrect waste units / fabricated capacities, and missing scenario area). The two existing scenario tests passed.
- Node 22: `npm run build` passed (existing bundle-size warning); `npm test -- --workers=3`: 142 passed.
- `npm run test:e2e -- tests-e2e/planning-honesty.spec.ts tests-e2e/plan-msh.spec.ts tests-e2e/twin-explorer.spec.ts`: 17 passed, one intended mobile skip for the desktop keyboard-focus test. Chromium 1440x900 and iPhone 13 emulation. The mobile test uses the existing single-city selector; it does not claim search is directly reachable from inside mobile comparison.
- The new browser test drives a fixture-backed city search, checks distinct Khatgal and Kranj weather readings, exercises all three explorer tabs, opens the exported JSON, returns to the same comparison without tearing down the first canvas, resets Kranj's scenario and opens Khatgal's Plan. The rendered Bangkok Plan test verifies the figures, absent utilization bars and coverage count. The two new tests use 390x844 CSS pixels on phone. Camera coordinates, live tile delivery in both panes, native Safari, real zoom and real provider behavior were not certified.
- Independent review (Wegener) prompted three revisions: disallow placeholder stress rankings without a city profile, show and export the unverified boundary condition, and allow sub-hectare inputs when less than a hectare remains. Scope B retains the curated-profile air benchmark and source audit.
- Non-Slop source gate passed with 32 existing backlog hits. First-screen renderer passed at 390/1024/1440, with existing long-line and small-target notices and no reported 320px overflow. This is not whole-product design clearance.

## Boundaries and rollback

- No edits to open PR #4 or #7 files, local flood work, feeds, shared styles, or deployment configuration. The base dependency audit still reports advisories; dependency remediation is separate. Scopes B through D are not part of this branch.
- Before any authorized release, use the PR preview to repeat the scoped smoke journeys. Reverting the patch would restore known false quantities and the missing-area failure; do not present a revert as a safe live fallback. Keep the affected outputs unavailable pending a forward correction.
