# STYLE.md: deliberate choices. Do not strip.

Owner: Dr Non Arkara. Last checked: 2026-12-25.

Everything here was chosen on purpose. Agents and reviewers read this before any design review, never remove or "fix" what it lists, and ask the owner if a choice seems to cause a real problem (contrast, legibility, a broken layout). This file beats every generic rule, including Non-Slop's.

## Type
- Display: `Archivo Narrow` (condensed geometric grotesk paired with the Wada palette system and tight map-rail headers).
- Body: `Source Sans 3` (neutral humanist sans for dense civic reading at 12–15px).
- Data & labels: `JetBrains Mono` / `Space Mono` with tabular numerals for coordinates, metrics, ratios, and source envelopes.
- Thai: `IBM Plex Sans Thai` (non-looped, matched height with Latin sans). Always set `lang="th"` on Thai text runs.

## Colour
- Ground: `#04060b` (cockpit ground) and `#101010` (interface black) for map-first satellite and spectral contrast.
- Primary ink: `#f7f5ef` (warm off-white), secondary ink: `rgba(247, 245, 239, 0.62)` (`>=4.5:1` on cockpit ground).
- Primary accent: `#f99d1b` (Sanzo Wada *Yellow Orange*, Plate 002) for active controls, findings, and focus rings.
- Structural deep: `#12354e` (Sanzo Wada *Dark Tyrian Blue*, Plate 002) for frames and deep contrast.
- Reading room: `#fff4d8` paper ground, `#181525` ink, and contrast-verified `--plate-ink` / `--header-ink` computed by `src/lib/wada-engine.ts` for each curated city's Wada plate.
- Data-viz & semantic colors: steel blue `#5b8ab0`, green `#2e6b3e` / `#34d399`, water `#b0c8d4`, warning `#fb8c00`, critical `#e53935` / `#991b1b`. Zero Tailwind indigo/violet.

## Devices
- Zero border-radius across instruments (only `50%` on true status dots / map markers).
- 1px hairline rules (`--line`) separating docked modules; no reflexive drop shadows on docked chrome, no backdrop blur glassmorphism.
- Compact mono uppercase eyebrows (`10px`, tracked `0.12em–0.16em`) for map telemetry, lens tabs, and bento diagram headers.
- Semantic left-border rules (`2px solid`) only where paired with text explaining the state or source caveat.

## Layout
- Map-first "surgical table": named grid `modular`. Map panes occupy ≥60% of the first desktop, tablet, and phone screen.
- Slim edge bars (`≤56px`), content-sized bento diagram rail (`300px` desktop / `272px` tablet / collapsible bottom sheet on phone) docked at the map's exit.
- Z-index uses the canonical 6-step scale only: `0 · 10 · 100 · 1000 · 1100 · 1200`.

## Voice
- EN: plain, direct, empirical — name the source, scope, date, and gap. No marketing filler.
- TH: natural Thai with non-looped type and `lang="th"` on Thai runs.
- ZH: Simplified when used.

## Protected voice
- phrase "the water came up the soi at four": opening of the field note
- marker "Sanzo Wada": this product applies his historic colour plates via Nonarkara/palette

## Allow
- rule eyebrow-caps in src/city-atlas.css: compact mono uppercase telemetry and lens labels in the map compare bar and bento rail
- rule eyebrow-caps in src/index.css: compact mono uppercase instrument labels in cockpit data panels
- rule cream-terracotta: vendored shared/design-tokens/dr-non-brand.css light-theme tokens (--white #f5f5f0 and darkened amber #b85c28)
- rule accent-border-card in src/index.css: semantic 2px-3px status/caption left rules paired with explicit state text and source caveats
