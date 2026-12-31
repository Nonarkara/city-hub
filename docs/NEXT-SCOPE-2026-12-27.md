# Cityhub: next scope, for planners and learners

Written 27 December 2026, after two independent audits (screens; numbers) and a look at the SLIC index data.

## Where it stands

Strong: figure-ground and green read at a glance, at one scale; missing data says so; 2 to 8 cities compare; share and embed work.
Weak: a planner can look, but cannot take a number into a report, choose their own site, or see all measures in one table.

## Done since this was written
All measures board in Compare (nine measures per city, one dot strip each) with a CSV that carries centre point, square, source and export date. It covers most of item 4 and part of item 1. Still open there: GeoJSON and PNG export, method notes, a pinned map release.

## Order of work

### 1. Numbers you can cite (first)
- Copy brief and a CSV carry: value, unit, centre point, square size, source, data date, app version, caveat.
- PNG of a pane with legend, scale bar and credit; GeoJSON of the lines and outlines used.
- One short method note per lens: what is measured, at what size, what it cannot say. Our Lynch thresholds are ours, not Lynch's.
- Pin the map data release, so a shared link gives the same number next month.
- Check one city by hand in a GIS and depthmapX, and publish the difference.

Done when: a student can paste a figure into an essay with its source, and get the same figure again.

### 2. Choose the place
- Drag the measured square (or drop a point) onto a neighbourhood or site.
- Compare two places in one city the same way as two cities.

### 3. SLIC cross-over
What exists today:
- SLIC publishes 163 cities (158 ranked), each value with source and level.
- 13 of the Hub's 20 cities are in it. Missing: Barcelona, Canberra, Brasília, Yala, Warsaw, Sofia, Kranj (matched by name).
- The levels are uneven. Disposable income and housing burden are mostly *derived*. Safety is mostly *national* (129 cities). Tolerance is mostly a *composite*. Transit access is missing for 156.

So:
- First, show the SLIC values beside the maps, each tagged city / national / derived / missing, read from SLIC's published file and not a second hand-kept copy.
- Then measure the form of each SLIC city once (a person checks each centre point) and draw scatter plots: form on one axis, SLIC on the other.
- A national value is never plotted against a city's form. Every plot shows the number of cities and says "goes together with", not "causes".
- One central square is not a whole city. The plot says so. Three or four squares per city would be a fairer later version.

Questions worth plotting: walking reach vs disposable income after rent; green cover vs housing burden; street integration vs cultural and public life; built coverage vs personal safety (city-level values only).

### 4. One table
All pinned cities against all measures, with definition and source on each row, sortable. This is also where SLIC values sit.

### 5. Learning mode
Per lens: what am I seeing, what to look for, one thing to try ("put an old centre beside a new town"). English, Thai, Chinese.

### 6. Test a change (later)
Remove or add a street or building, re-run reach, syntax and shade, and show before and after.

Research notes from 30 Dec 2026: [UNL research from the Urbanism and UrbanEyes posts](RESEARCH-2026-12-30-URBAN-ANALYSIS-POSTS.md).

## Smaller items left from the audit
- City image counts a 4 km square while a ground layer draws a 2 km one.
- Note cards cover too much of each map, most on phones.
- Radar axes (GRN, WLK, EQL, FLW, AIR) are not spelled out.
- "Green" means both area share and m² per person.
- Green per person and GDP are hand-entered, with no source or year. Source them or remove them.
- Phone lens bar text is 9 px.
- 3D models are small in the panes at 8 cities.

## Not checked
A real phone, screen readers, and the Plan, Ask and Add-city screens.
