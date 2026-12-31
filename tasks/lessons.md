# Lessons — UNL City Hub

## 2026-12-31 · Blocking a server in a browser test does nothing if a service worker does the fetching
- **What went wrong:** the first smoke test "blocked every outside server" with `page.route`, yet the street backdrop still loaded. The service worker fetched it, and `page.route` never sees those requests. The test would have passed while depending on the servers it claimed to do without.
- **Correct behaviour:** set `serviceWorkers: 'block'` in the Playwright config whenever a test claims something works offline or with a server down. Then prove the test can fail: with the prepared files moved away, all three layers tried failed.
- **How to recognise:** a screenshot from an "everything blocked" test shows tiles that could only have come from outside.

## 2026-12-31 · Listed cities are prepared: three bakes belong together
- **What went wrong (caught in review):** once walks came from prepared files, "What if?" would have measured before and after on two releases of the street map, and the weekly check told people to run only two of the three bakes.
- **Correct behaviour:** after a new Overture release run `bake:walks`, `bake:places` and `bake:measures`, then `npm test`: `tests/prepared-places.spec.ts` fails when they disagree. Bump the version in a fetcher's key when its measurer changes; old files are then ignored.
- **How to recognise:** the same city shows two figures for one measure, or `npm run check:walks` names a new release.

## 2026-07-21 · A "valid" Mapbox token can still 401 on tiles — the account was disabled
- **What went wrong:** After swapping in a new restricted Mapbox token, the map was black. `/tokens/v2` said `TokenValid`, so the token looked fine — but every tile/style request returned `401 {"message":"Not Authorized - Invalid Token"}`. Chased it as a URL-restriction/scope problem for several cycles. Root cause: the **whole Mapbox account** is disabled (free-tier cap or billing) — the OLD token 401s identically, and 401s are cache-controlled 12h.
- **Correct behaviour:** When Mapbox tiles 401, test BOTH the token metadata (`/tokens/v2`) AND a raw tile fetch. TokenValid + tile-401 = account-level, not token-level; no token change fixes it (billing is Dr Non's). Don't trust a URL-restricted token via curl OR the in-app Browser pane either — both lack a real origin and 401 the same way a broken token would. Only real Chrome on the live allowlisted domain is a valid test.
- **How to recognise:** all tokens 401 at once; `/tokens/v2` = TokenValid; `cache-control: max-age=43200` on the 401. See [[reference_mapbox-account-down]]. Fix path: go tokenless (ESRI + AWS Terrarium + OSM) — it's more resilient and matches "open + precise" anyway.

## 2026-07-21 · Tokenless 3D city stack (no Mapbox): Terrarium terrain + OSM building extrusion
- **What went wrong / learned:** Needed Google-Earth-style 3D for Kranj but Mapbox was down. Mapbox's `composite`/`building` layer and terrain-dem are the usual path — all dead here.
- **Correct behaviour:** Fully tokenless works and is cleaner: `raster-dem` from **AWS Terrarium** (`s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, `encoding:'terrarium'`) + `map.setTerrain` drapes ANY basemap (ESRI satellite → relief). Buildings: bake OSM footprints once to a static GeoJSON (Overpass; **main mirror needs a User-Agent header or it 406s** — use kumi mirror or set UA) and `fill-extrusion` by a computed height property. 3D cities need pitch set at BOTH map init (deep-link path) and in flyTo (tab-click path) — the fly effect skips the first mount.
- **How to recognise:** if a demo needs 3D and Mapbox is unavailable/undesired, reach for Terrarium + OSM, not Mapbox composite. See [[feature_kranj-3d-demo]].

## 2026-06-26 · city-hub Pages project is NOT git-auto-deployed (deploy = build + wrangler)
- **What went wrong:** Twice told Dr Non "pushed, refresh in ~3 min" assuming a `git push` to the GitHub repo auto-builds Cloudflare Pages. It does not. `wrangler pages project list` shows `city-hub` with **Git Provider: No**; production sat on commit `a3c6f31` for 2 weeks while I pushed commits to GitHub that never went live.
- **Correct behaviour:** Deploy is **manual, local-build + direct upload**:
  `npm run build` (Vite inlines `VITE_*` from `.env.local` at build time) → `wrangler pages deploy dist --project-name=city-hub --branch=main`. The main alias `city-hub.pages.dev` updates within seconds.
- **How to recognise:** `git push` alone never changes the live site. Confirm with `wrangler pages deployment list --project-name=city-hub` or `curl -s https://city-hub.pages.dev/ | grep index-` (bundle hash changes). `unl-city-hub.pages.dev` is the older secondary alias; active prod is `city-hub`.

## 2026-06-26 · Preview sandbox blocks external map tiles — verify maps on the deployed site via Chrome MCP
- **What went wrong:** Spent many cycles trying to verify the Mapbox traffic overlay in the Claude Preview sandbox. The sandbox iframe blocks external tile servers (NASA GIBS = `Failed to fetch (0)`, Mapbox tiles never requested), so panes render **black** and `map.isStyleLoaded()` stays false → the overlay (correctly) never applies. Looked like a code bug; it was the environment.
- **Correct behaviour:** A direct `fetch()` from `preview_eval` *can* reach the tile servers (different context) — use it to prove endpoint+token work (Mapbox traffic tile `200`, 44 KB). To verify maps actually **render**, use the **Chrome MCP** (`mcp__Claude_in_Chrome__*`) against the deployed URL — a real browser, no sandbox CORS wall. That's where the traffic congestion lines showed.
- **How to recognise:** Maps black in preview but open-meteo etc. return 200; console shows `AJAXError: Failed to fetch (0)` for tile hosts. Verify on the deployed site, not in preview.

## 2026-06-26 · Stale SPA after redeploy → "Failed to fetch dynamically imported module"
- **What went wrong:** After deploying, opening Split in the browser threw `Failed to fetch dynamically imported module: .../SplitCompare-<oldhash>.js` → ErrorBoundary ("SYSTEM ERROR"). The browser had the **old cached `index.html` shell** referencing lazy-chunk hashes the new deploy deleted.
- **Correct behaviour:** Not a code bug. Hard-reload / cache-bust (`?cb=...`) or visit the deployment-specific subdomain for the fresh shell. A normal user reload fixes it.
- **How to recognise:** `Failed to fetch dynamically imported module` naming a chunk hash that 404s, right after a redeploy.

## 2026-06-10 · Grid snap system — floating panels obstructing map

- **What went wrong:** `.small-multiples-wrap` and `.multicity-chart-wrap` were positioned at `right: 340px` with `width: 340px`. At 1456px viewport the SmallMultiplesGrid was covering x:776–1116 — deep inside the map center zone. Map visible area shrank to ~245px wide. The `.counterpart-strip` bled from `left:220px` all the way to `right:0`, running under the right panel instead of stopping at its left edge. `.compare-panel` had a hard-coded `z-index: 20` outside the design system z-scale. Topbar mode buttons ("SIT ROOM", "ACTION CENTER") wrapped at 1280–1400px viewport widths.
- **Correct behavior:**
  - Every floating panel must snap to a zone boundary — never float freely inside the map zone.
  - `--snap-right: 320px` is the right panel left edge. Use `right: 320px` for panels that should abut the right column.
  - SmallMultiplesGrid defaults to `collapsed: true` — shows only a 44px toggle strip. User opts in to expand it. Map stays clear by default.
  - CounterpartStrip: `right: 320px` (not `right: 0`) to stop at the right panel boundary.
  - z-index values must use CSS variables (`var(--z-modal)`, `var(--z-overlay)`, etc.) — never raw numbers.
  - Topbar labels wrapped inside `<span className="topbar-btn-label">` — hidden via `@media (max-width: 1400px)` so `·` dots remain as affordances, aria-labels preserve accessibility.
- **How to recognize:** If any fixed-position element uses `right: N px` where N ≠ 0 and N ≠ 320 (right panel width), verify the element is actually snapped to a zone boundary and not floating in the map zone. If a panel is always-visible by default and wider than ~120px, it should have a collapse toggle.

## 2026-05-25 · GISTDA AirQuality_hourly endpoint is intermittently empty
- **What went wrong:** Built PM2.5 STATIONS layer expecting the GISTDA `FR_Fire/AirQuality_hourly` service to be populated. At PoC time the entire service returned 0 features across all provinces, leaving the layer empty.
- **Correct behavior:** The KPI panel's live PM2.5 uses a different endpoint (`pm25.gistda.or.th/rest/getPm25byLocation`) which always has data. The stations layer is wired correctly — just upstream-dry.
- **How to recognize:** Returns shape `{ features: [], displayFieldName, fieldAliases, ... }` with `featureCount === 0` consistently. Service still responds 200 OK.
- **Treatment:** Don't fake. Layer renders empty when source is empty. Document the gap in the layer tooltip.

## 2026-05-25 · GISTDA hotspot_npp_daily service hasn't refreshed since Apr 2023
- **What went wrong:** Shared lib `fetchHotspotsGeoJSON()` uses `where=datetime > CURRENT_TIMESTAMP - 2` — but the field is `date` (epoch ms), not `datetime`. ArcGIS returns 400 "Failed to execute query".
- **Also:** When unfiltered, the endpoint returns 1001 features all dated 2023-04-06 — the upstream service hasn't been refreshed in years.
- **Correct behavior:** Fetch unfiltered (1000-row cap) and filter client-side by the `date` epoch field. Be honest about the vintage in the layer description.
- **How to recognize:** ArcGIS 400 error with message "Failed to execute query." for time-clause queries; or all features showing the same `date` from years ago.
- **Treatment:** Bypassed the shared lib helper for this specific endpoint in `src/data/gistda.ts`. Wave 2 should report this upstream to GISTDA and consider a different source (NASA FIRMS via Worker proxy).

## 2026-05-25 · CORS walls confirmed for FIRMS + data.go.th
- **What went wrong:** Direct browser fetch to `firms.modaps.eosdis.nasa.gov` and `data.go.th/api/3/...` both fail with `TypeError: Failed to fetch` (CORS preflight blocked).
- **Correct behavior:** Plan B already in the playbook §02 — server-side proxy via a single Cloudflare Worker. Don't burn cycles trying public CORS proxies (rightly blocked by Claude Code's sandbox as data exfiltration risk).
- **How to recognize:** `TypeError: Failed to fetch` with no HTTP status; OPTIONS preflight returns 4xx or no CORS headers.
- **Treatment:** Honest empty state in the UI ("CORS BLOCKED · WAVE 2 WILL PROXY"). Layers/panels are wired and will populate once the proxy lands.

## 2026-05-25 · Preview screenshot tool letterboxes viewport
- **What went wrong:** After `window.location.reload()` in the preview, the in-page viewport size persisted at 1280×720 but the screenshot tool rendered the app within a much larger frame with extensive black letterbox.
- **Correct behavior:** Verify via `preview_eval` (which reports the true viewport) before assuming the screenshot is broken. Use `preview_resize` to set explicit dimensions — preset names sometimes reset to the wrong defaults.
- **Treatment:** Trust eval over screenshot for layout state. Screenshots are still useful for color and visual style verification when the viewport renders correctly.

## 2026-12-26 · Longdo `mode=traffic` is a street map, not traffic
- **What went wrong:** the Bangkok traffic layer used `mode=traffic`, an opaque street map with no congestion on it, so it hid the satellite and showed no traffic.
- **Correct behaviour:** use `mode=trafficoverlay` (transparent, green/amber/red, up to zoom 15). It sends no CORS header, so it goes through the worker's `/longdo` route.
- **How to recognise:** look at one raw tile. If it has no transparent pixels, it is a basemap, not an overlay.

## 2026-12-27 · A publish from a stale checkout replaced another session's live work
- **What went wrong:** the push was rejected as behind, the chained command carried on, and `wrangler pages deploy` replaced a newer live build (embed in Thai and Chinese) for a few minutes.
- **Correct behaviour:** publish only through `npm run deploy`, which now fetches and refuses while behind the shared branch. Never chain a deploy after a push with `set -e` alone.
- **How to recognise:** more than one worktree or session on this repo, or `git push` says non-fast-forward.

## 2026-12-28 · One doorstep decided a city's walking figure
- **What went wrong:** "ten minutes on foot" was measured from one corner. Moving it 100 to 300 m changed the answer by up to 30 points (Johannesburg 30 to 63, Sri Racha 6 to 37), and cities were ranked on it.
- **Correct behaviour:** measure from up to 30 corners within 300 m, show the middle one and the range half of them fall in, and call one city higher only when the ranges do not overlap. The map still draws one walk, so say what that walk reaches.
- **How to recognise:** a figure that depends on a chosen point. Nudge the point; if the answer jumps, it needs a range.

## 2026-12-28 · A worktree without `.env.local` builds a broken live site in silence
- **What went wrong (caught in time):** the release worktree had no `.env.local`, so the build would have sent live data calls to 127.0.0.1. Tests and build were green.
- **Correct behaviour:** link `.env.local` into the worktree before `npm run deploy`. `scripts/deploy.sh` now refuses without `VITE_PROXY_URL`.
- **How to recognise:** publishing from any checkout other than the usual one.

## 2026-12-29 · An imagined figure must carry its own label
- **What went wrong:** "An idea, not a plan" stood only in a note that other messages replaced, so 43% stood under Kranj's name as if it were real. Also: a link end landing exactly on a corner made a street of -1e-13 m, and the walk never ended; the tidy test grid hid it, real cities showed it at once.
- **Correct behaviour:** Put the mark on the figure itself. Clamp computed lengths at zero. Try the maths on real cities before believing a grid. Keep "failed" apart from "what to tell the reader": one variable for both left "Measuring…" on screen for ever.
- **How to recognise:** A caveat in a different element from its number; a graph edge whose length comes from a subtraction. Browser tests timing out in `boundingBox` with the load average above 100 measure the machine, not the page: wait and run again.

## 2026-12-31 · A smaller square changes what the edge does
- **What went wrong:** Sun was carried from a 2 km square to a 500 m one unchanged. Buildings outside the square cast nothing, which was noise at 2 km and wrong at 500 m: Berlin's Chamissoplatz read 87% in shade at 15:00 on 31 December, 99% once the 250 m around it was counted.
- **Correct behaviour:** When a measured area shrinks, ask of every figure how far away its causes stand. Compute on the larger area, count only the square (`rim` in `city-shade.ts`).
- **How to recognise:** Bright strips along the sunward edge of the square.

## 2026-12-31 · A derived copy is not the thing itself
- **What went wrong:** The pane used a copy of the place with its size taken off while streets were on top, and "Measure here" and "What if?" passed that copy on, so a 500 m place became a 2 km one for good.
- **Correct behaviour:** Draw from the copy; save, link and hand on from the original (`listed` in `CompareMapPane`).
- **How to recognise:** Any action that writes state or a URL while a temporary mode is on. Test it in that mode.

## 2026-12-31 · A missing reading must not become a zero anywhere down the line
- **What went wrong:** `Number(null)`, `Number('')` and `?? 0` turned missing air readings into 0, which every colour scale shows as clean. Fixing the parsers was not enough: dropping missing hours closed up the time axis (false spikes), too little history read as "stable", and `if (x) setX(x)` left old readings up as live after an outage.
- **Correct behaviour:** `parseReading` gives null for missing and keeps a real 0. Lines break at gaps, trends use only the unbroken hours since the last gap, too little data gives no verdict, and a failed refresh clears the old value.
- **How to recognise:** Fake a feed with nulls, then with nothing, and look at the page. Any green, "stable", arrow or winner star without a reading is the fault.

## 2026-12-31 · An index is not a concentration
- **What went wrong:** the comparison panel held US AQI history against the WHO guideline in µg/m³. Bangkok's week showed as 93 "µg/m³"; the PM2.5 mean was 24. The name `history.weekAvg` carried no unit.
- **Correct behaviour:** ask the feed for the quantity on the label (`pm2_5`), and put the unit in the type's comment. Cut days in the city's own zone from a UTC feed: Open-Meteo applies one offset to the whole range, an hour out after a clock change.
- **How to recognise:** a week above 60 µg/m³ in a city that is not in a smoke episode; a number compared with a guideline whose unit you cannot find in the request.
