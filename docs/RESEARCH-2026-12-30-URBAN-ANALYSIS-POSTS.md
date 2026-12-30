# UNL research: Instagram urban-analysis posts (30 Dec 2026)

Research accompanying UNL (hub.nonarkara.org). Reviewed by Peter on 30 Dec 2026. These notes are for building later; nothing in this document is live in the app yet. Items marked Build now should come after PR #10 (compare upgrades) merges, so they don't conflict with it.

## Part A: Claude for Urbanism carousel

*Source reviewed: [@abhinavbwj, "Claude for Urbanism!", 28 December 2026](https://www.instagram.com/p/DhgPIB4kiZD/?img_index=8). Checked against the current `main` README, `package.json`, `scripts/bake-walks.mjs`, `scripts/bake-measures.mjs` and `scripts/bake-city-buildings.py` in [Nonarkara/city-hub](https://github.com/Nonarkara/city-hub). City Hub is MIT-licensed and serves static React/MapLibre output. Prefer offline precomputation that publishes GeoJSON, so the browser and Cloudflare Worker do not gain Python dependencies.*

**Rules for every addition**

- Keep the existing canonical walking and city measures. `scripts/bake-walks.mjs` publishes the shared `/data/walk.json`, and `scripts/bake-measures.mjs` uses the app's own measurement code. New layers should reuse those engines or be validated against them; do not publish a second, conflicting value for the same measure.
- Store every feature with its source IDs, source URL, data release or retrieval date, method, parameters, licence and attribution. Write missing values as `null`, never zero, and publish coverage percentages for each city.
- Do **not** copy the median floor-count fill, the blanket 3.2 m per floor, or height estimates from these slides. Follow the existing provenance rule in `scripts/bake-city-buildings.py`: every height has a named source. Any derived ratio must retain the input height's source and distinguish recorded heights from modelled ones.
- Calculate lengths, widths and areas in a local metric projection, and export GeoJSON in WGS 84. Use the same study-area definition and method when comparing cities.
- Translate interface labels, method notes and missing-data states into EN/TH/ZH. Preserve original place names and use language-specific OSM name tags only when present; otherwise show the original name.
- OSM-derived GeoJSON needs "© OpenStreetMap contributors" and ODbL attribution and share-alike handling. Put the same attribution on PNG exports. Sources: [OSM copyright](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).

### A. Tools

| Tool | UNL fit |
|---|---|
| OpenStreetMap (ODbL data) | **Build now:** use cached OSM extracts as the shared source for new station, transit, cycle-path and daily-needs layers, preserving OSM IDs and `name`, `name:th`, `name:en`, `name:zh`. |
| NetworkX (BSD-3-Clause) | **Build now:** optional offline job for station-catchment and sampled street-centrality layers, served as static GeoJSON. Equivalent calculations can use the existing TypeScript walking code. |
| GeoPandas (BSD-3-Clause) | **Build now:** optional offline step to clean, project and export new layers as GeoJSON. Existing pipelines can do the same work; adding GeoPandas is not mandatory. |
| OSMnx (MIT) | **Build now:** use an isolated offline job to download and cache walkable street networks for cities that need the new layers. Use `ox.convert.to_digraph`; slide 6's `ox.convert_to_digraph` does not exist in the current source. Cache and reuse extracts instead of querying public servers on each page view. |
| QGIS (GPL-2.0) | **Build now:** use it manually to review new layers and produce attributed PNG exports. No need to add QGIS to the web app. |
| momepy (BSD-3-Clause) | **Research only:** evaluate street width and enclosure on two cities with good data coverage. Current source requires Python ≥3.13. |
| Ladybug (AGPL-3.0) | **Research only:** optional shade layer after height coverage is known. Review AGPL obligations before integrating or modifying it in a network service. |
| Claude (proprietary) | **Research only:** may help a developer draft code, but must not generate published coordinates, heights or distances. |
| Promoted book (licence unknown) | **Not relevant:** the methods are visible in the slides and upstream tools. |

### A. Ideas by slide

| Slide | Idea | UNL fit |
|---|---|---|
| 1 | Nearest metro station by walking network | **Build now:** export a movement layer assigning walking-network segments to the nearest recorded rail station, with station ID, distance in metres and unreachable segments as `null`. Compare Bangkok BTS/MRT with other cities using the same edge lengths. Split long segments or otherwise record boundary segments instead of assigning every whole segment by its starting node. |
| 3 | Placement of new clinics | **Build now for mapped access; research only for proposed sites.** Add to daily needs: walking distance and a stated walking-time estimate from each building to the nearest mapped clinic, and shares within 5, 10 and 15 minutes. Label results "mapped OSM clinics" because absence from OSM does not prove absence on the ground. Do not present suggested new sites as measured data. |
| 4 | Floor area ratio by city | **Research only:** compute FAR only where floor counts are recorded, and first compare floor-count coverage across cities. Footprint × floors is still an approximation of floor area. Publish the coverage beside any value. |
| 5 | Building shade at a chosen time | **Research only:** prototype with sourced heights only. Label buildings without heights as unknown and do not draw invented shadows. Include date, local time and the excluded-building count. |
| 6 | Street centrality and dead ends | **Build now:** add a movement overlay showing sampled edge betweenness on a defined walking or cycling graph, with seed, sample size and graph type stored. Cap the sample at the number of nodes. Mark one-sided boundary effects and label the layer as network structure, not observed traffic. Dead ends should be reported separately from study-area boundary cuts. |
| 7 | Cycle-network continuity | **Build now:** add a cycle-connectivity layer based on shared OSM nodes, and export component ID and length. Show candidate gaps only as candidates. If a buffer method is also shown, store its tolerance and keep it distinct from topological connectivity, because buffering can join nearby unconnected paths. |
| 8 | Street width and height-to-width ratio | **Research only:** run momepy on a small area using recorded heights. Leave the ratio `null` when height or a measured width is missing, or when momepy reports only its maximum tick length. Compare coverage between cities before adding it side by side. |
| 9 | Street slope | **Research only:** evaluate a named, licensed elevation dataset and its resolution. Derive slope along the street from that dataset; leave missing elevations as `null`. Bridges, tunnels and coarse terrain need separate handling. |
| 10 | Building construction year | **Research only:** use dated official registers per city after checking each licence. Show unknown years in grey. Do not assume Bangkok has the same coverage as Amsterdam. |
| 11 | Buildings far from parks | **Build now:** add a daily-needs park layer with two clearly separate distances: straight-line distance to the nearest mapped park of at least 0.5 ha, and walking distance where a sourced park entrance or defensible network connection exists. Reuse the existing green and walking measures where they overlap. |
| 12 | 5/10/15-minute walking reach | **Build now:** extend the movement lens with downloadable GeoJSON of reachable walking streets at 5, 10 and 15 minutes, generated from the existing City Hub walking engine. Store and label the assumed walking speed, and do not treat time as a direct measurement. Leave out or mark areas where the street data is missing. |

Suggested first release: walking-reach GeoJSON export (slide 12), nearest-station catchments (slide 1), and walking access to mapped clinics and parks (slides 3 and 11). These reuse existing movement and daily-needs data and require the fewest new assumptions.


## Part B: UrbanEyes Barcelona site-analysis tutorial

UrbanEyes Barcelona site-analysis tutorial — research note, 30 December 2026

**Source:** UrbanEyes, [@urbaneyes_app Instagram carousel](https://www.instagram.com/p/DhhtNoejIzr/), 29 December 2026, "How to make this site analysis sheet, step by step". This note records general methods in our own words. The carousel and its artwork are the vendor's content; do not copy them into the repository.

**Summary.** The tutorial explains a Barcelona presentation sheet contrasting the regular Eixample grid with the older city, using the former city wall as the dividing story. It uses aligned thematic maps, consistent colours across 2D and 3D, arrival streets and a five-minute walking ring, exploded layers, numerical comparisons and street sections, and a final sheet with sources.

**Tools and licences**
- [UrbanEyes](https://www.urbaneyes.in/): proprietary, operated by Urb And Eyes LLP ([legal](https://www.urbaneyes.in/company/legal)). [Maps terms](https://www.urbaneyes.in/maps/terms) prohibit scraping, bulk harvesting or automating Maps to build a competing map or data product, and prohibit reselling raw exports or derived data feeds. Do not ingest UrbanEyes exports into UNL.
- [Rhino](https://www.rhino3d.com/en/sales): proprietary commercial 3D software. Not a UNL dependency.
- [Affinity by Canva](https://www.canva.com/newsroom/news/all-new-affinity/): proprietary freeware. Not a UNL dependency.
- [OpenStreetMap](https://www.openstreetmap.org/copyright): ODbL. Credit OpenStreetMap contributors and state the ODbL licence. Adapted databases distributed by UNL remain under ODbL. Hosted OSM services have separate usage policies.
- [Overture Maps](https://docs.overturemaps.org/attribution/): [buildings](https://docs.overturemaps.org/guides/buildings/) and [transportation](https://docs.overturemaps.org/guides/transportation/) ODbL; [places](https://docs.overturemaps.org/guides/places/) CDLA Permissive 2.0 and Apache 2.0. Preserve per-feature source and licence information.
- Code references: [OvertureMaps/overturemaps-py](https://github.com/OvertureMaps/overturemaps-py), MIT.

**Build now**
1. **Aligned comparison set.** In Compare, let the user view figure-ground, walking/movement, building heights and daily-needs POIs over the same user-selected or existing study area in each city. Use equal physical extents and the same scale and orientation across cities. Put the centre, square size and data release in the exported data. Avoid adding eight maps merely to match the tutorial.
2. **Consistent colours with honest heights.** Keep one shared height classification across all compared cities. Buildings without a recorded height remain a separate grey "no height on record" category, with a count. [Overture building](https://docs.overturemaps.org/schema/reference/buildings/building/) height is optional; a recorded floor count is not a height measurement.
3. **Five-minute walking view.** Draw the reachable street network using UNL's existing walking graph and stated speed (4.8 km/h). If a straight-line circle is also displayed, label it as straight-line reach. A tapered arrow should only encode a defined quantity; otherwise use uniform lines.
4. **Defined comparison numbers.** For each city, add or align a small table of metrics computed over equal-area squares, such as building coverage and mapped daily-needs counts. Each metric states its formula, unit, denominator, source, date and missing-data coverage. Walk distances use the street network. Missing values stay null.
5. **Export together.** Include the selected layers in GeoJSON with source, release, licence and provenance, and in PNG with legend, scale bar, method note and attribution. Provide labels and method notes in EN/TH/ZH. Use recorded multilingual names where available ([OSM names](https://wiki.openstreetmap.org/wiki/Multilingual_names)); otherwise fall back to the original name.

**Research only**
- Street cross-sections between two user-selected points or along a user-defined line. Measure the gap between mapped building footprints and call it a building-to-building gap unless an official street-width source exists. Use the same vertical and horizontal scale for compared sections. Leave unknown heights undrawn.
- Optional exploded 3D view of streets, trees and buildings, all from the same camera and extent.
- Historical boundaries as overlays, only from a sourced historical dataset, marked as historical and approximate where appropriate.
- A printable A1 or A3 comparison sheet after PNG and GeoJSON exports exist.
- Traffic-noise layer, only where a licensed noise dataset exists for that city.

**Not relevant**
- Integrating UrbanEyes, Rhino or Affinity into UNL; reconstructing demolished structures without source geometry.

**Acceptance checks**
- Changing city does not change the comparison extent or the height scale.
- A building with no height is null in GeoJSON and labelled unknown in PNG.
- Every exported distance or area can be traced to source geometry and a stated method.
- Every GeoJSON and PNG carries the required attribution and licence.
