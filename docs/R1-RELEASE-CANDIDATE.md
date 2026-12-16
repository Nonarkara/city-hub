# R1 release candidate: dependency refresh and integration

**Decision: draft for review. Not production clearance.**

The branch keeps PR #8 at commit `6d3ccd1` and reapplies the two commits from PR #7 (head `1a49037`) unchanged on top. The integration before this refresh has tree `8ebeac2e21ee7b31eff6f7545c8a13ce04766c8d`, the exact tree in Astra's rehearsal. Canonical main at intake: `54a23bf`. No original PR branch was changed. Neither PR #4 nor the owner's local flood edits are included.

## Dependency disposition

| Installed dependency path | Before → after | Evidence and limit |
| --- | --- | --- |
| Vite React plugin → Babel core and helper-compilation-targets → semver | 6.3.1 → 6.3.2 | Both parents declare `^6.3.1`. Build-time; both resolve the patched version. [Advisory](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) |
| Firebase Database → faye-websocket → websocket-driver | 0.7.5 → 0.8.3 | Faye declares `>=0.5.1`. Existing Faye client loads on Node 22. [Critical advisory](https://github.com/advisories/GHSA-v36f-rjg3-3v46), [one advisory fixed in 0.8.3](https://github.com/advisories/GHSA-pgmr-8h6h-x8vv) |
| websocket-driver → websocket-extensions | 0.1.4 → 0.3.0 | Required by the updated driver (`>=0.2.0`). The lockfile contains only the three dependency changes relative to the combined tree. |
| Firebase Firestore → gRPC | 1.13.6, unchanged from PR #7 | Existing override outside Firestore's declared `~1.9.0`; no new override. Offline document construction and cleanup pass. Authenticated transport not tested. |

The Vite/Rollup output inventory inspected modules with rendered bytes across ten application chunks: neither semver, Firebase Database, Faye, the driver/extensions, nor gRPC appeared. The local production output also matched Astra's pre-refresh combined build byte-for-byte (`diff -qr`). The installed Node dependency graph is not proof of a public WebSocket listener. This audit covers the root npm lock/tree at verification time, not separately deployed Worker tooling, authenticated services, or provider infrastructure.

## Verification

| Check | Result |
| --- | --- |
| Node 22 clean `npm ci --no-fund` | Pass, 187 packages installed |
| `npm audit --package-lock-only`, `npm audit --omit=dev` | Both **0 reported vulnerabilities**. Pre-refresh integration had 2 affected packages; main had 9 at Astra's audit. |
| `npm run build` | Pass, 218 modules; pre-existing large-chunk warning |
| `npm test -- --workers=3` | **146 passed**, up from 144 in pre-refresh integration; two new tests resolve packages from the installed consumers, not the lockfile alone |
| Full `npm run test:e2e` (desktop and mobile Chromium) | **53 passed, 2 skipped, 1 failed**. Both intentional skips were retained. Planning-honesty, Plan geometry and twin-explorer passed within the full run. Astra's earlier 17/1 was a scoped run, not a previous full-suite pass. |
| `npm run check:slop` | Pass; 32 existing baseline hits. No design change beyond previously reviewed #8. |
| Independent review | Descartes independently checked registry ranges, installed paths, offline Firestore and PR ownership. No dependency code blocker identified. Not a GitHub approval or browser-suite rerun. |

### Browser release blocker: mobile More control

At 390×844, `tests-e2e/compare-ui.spec.ts:249` found the control **18 CSS px** tall where the test requires at least **44 px**, before the click check. The full run failed here, and focused replay failed 3/3 on the candidate dev server. On local production builds, it failed 2/3 on the candidate and 3/3 on Astra's byte-identical pre-refresh build, with the same 18 px measurement. A separate probe that held the lazy comparison import and waited for the loading view measured 44 px both before and after release on both trees; that did not establish the root cause. The test and application UI are unchanged.

Treat this as a pre-existing, timing-sensitive geometry failure, not a passing mobile release gate. Under R2, capture CSS state and the touch region at startup, settle the cause, keep both the startup and ready-state cases covered, then rerun the full suite. Do not weaken the height assertion. R2 also still owes painted map and camera retention, production service-worker update/offline tests and real-device evidence.

## Handoff

- Review the integration as one draft candidate, or have the owner choose a separate merge sequence for #7 and #8. Do not merge both paths. No main push, merge, manual workflow dispatch, environment copy, paid transport test or deployment.
- R3 still gates exposed civic claims; R4 contours and R5 validation are not part of R1. The exact verified candidate commit is recorded on the draft PR.
