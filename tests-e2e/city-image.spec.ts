import { expect, test } from '@playwright/test'

// The browser cannot call the Overpass mirrors directly — `User-Agent` is a
// forbidden header name — so it goes through the same-origin proxy at
// `/api/overpass` (see src/lib/osm/overpass-http.ts). These mocks have to
// intercept the path the browser actually requests, not the upstream path:
// mocking `**/api/interpreter` left these tests green while the real journey
// hit the network and failed, because `npm test` does not run tests-e2e.
const OVERPASS_PROXY = '**/api/overpass'

test('Lynch elements change both maps and preserve return to satellite', async ({ page }, testInfo) => {
  await page.route(OVERPASS_PROXY, async (route) => {
    const query = decodeURIComponent(route.request().postData() ?? '')
    const kranj = query.includes('46.')
    const lat = kranj ? 46.24 : 13.756
    const lon = kranj ? 14.355 : 100.501
    await route.fulfill({ json: { osm3s: { timestamp_osm_base: '2026-10-15T00:00:00Z' }, elements: [
      { type: 'way', id: 1, tags: { highway: 'primary', name: 'Test route' }, geometry: [{lat, lon}, {lat: lat + 0.01, lon: lon + 0.01}] },
      { type: 'node', id: 2, tags: { place: 'neighbourhood', name: 'Test neighbourhood' }, lat, lon },
      { type: 'node', id: 3, tags: { historic: 'monument', name: 'Test landmark' }, lat: lat + 0.005, lon },
    ] } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await page.getByRole('button', { name: 'Paths', exact: true }).click()
  // Paths is the opening lens, and it reports measured structure rather than a
  // raw feature count: one named route, nothing joining it, so detached. The
  // surface strip owns that city's counts; the primary caption carries the
  // reading note, and the secondary pane — which no strip describes — keeps its.
  await expect(page.locator('.form-panel').first()).toContainText('0 linked · 0 sparse · 1 detached')
  await expect(page.locator('.city-image-caption').first()).not.toContainText('named path')
  await expect(page.locator('.city-image-caption').nth(1)).toContainText('1 named path')
  await page.getByRole('button', { name: 'Districts', exact: true }).click()
  // District and landmark counts are city-level too, so they live in the strip;
  // the primary caption keeps the reading note and the place name.
  await expect(page.locator('.form-panel').first()).toContainText('DISTRICTS')
  await expect(page.locator('.city-image-reading')).toContainText('not perceived boundaries')
  await page.getByRole('button', { name: 'Landmarks', exact: true }).click()
  await expect(page.locator('.city-image-caption').first()).toContainText('Test landmark')
  const width = page.viewportSize()!.width
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

  // The reading line must be a BAND, not a column. It was a flex child of the
  // row-direction .twin-map-workspace, so 39px of text stretched to fill 667px of
  // height beside the maps and took a third of the map width with it. Asserted
  // as geometry because a build passing proves nothing about layout: the void
  // was in the CSS, and the CSS compiled fine for weeks.
  const band = await page.evaluate(() => {
    const rd = document.querySelector('.city-image-reading')!.getBoundingClientRect()
    const grid = document.querySelector('.split-grid')!.getBoundingClientRect()
    return {
      readingH: Math.round(rd.height),
      readingW: Math.round(rd.width),
      // A column would sit beside the grid, sharing its vertical span.
      beside: rd.left >= grid.right - 2,
      gridW: Math.round(grid.width),
      viewH: window.innerHeight,
    }
  })
  expect(band.beside).toBe(false)
  // A band, not a column — measured against the viewport, not a fixed pixel
  // count. The old column was 667px of a 900px screen; the phone band is 98px
  // of 844px because the question legitimately wraps at 390px wide. Both are
  // correct. What must never return is one that grows toward the pane height.
  expect(band.readingH).toBeLessThan(band.viewH * 0.25)
  // The maps keep the width the void used to hold. Scaled to the viewport, not
  // a fixed number: on a phone the grid is correctly full-width because panes
  // stack there, so the desktop symptom has no phone equivalent.
  expect(band.gridW).toBeGreaterThan(width * 0.6)

  await page.screenshot({ path: testInfo.outputPath('city-image.png') })
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Satellite lens' })).toHaveCount(2)
  await expect(page.locator('.split-pane-stats')).toHaveCount(2)
})

test('city image provides retry when public data fails', async ({ page }) => {
  await page.route(OVERPASS_PROXY, (route) => route.fulfill({ status: 503, body: 'Unavailable' }))
  await page.goto('/')
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await page.getByRole('button', { name: 'Paths', exact: true }).click()
  await expect(page.locator('.city-image-caption').first()).toContainText('Public map data unavailable', { timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Retry', exact: true }).first()).toBeVisible({ timeout: 20_000 })
})

function isTileRequest(url: string): boolean {
  return /\.(webp|png|jpe?g|pbf)(\?|$)/i.test(url) || /tiles?|arcgis|mapbox/i.test(url)
}

// City image used to swap the entire map style for a single flat background
// layer, on the theory that OSM proxies should be read without a basemap
// "cladding". The result was not honesty, it was an unreadable pane — and a
// blank half-screen whenever a read failed, directly under copy that promised
// "the satellite view underneath is unaffected".
//
// The proxies still need somewhere to sit, and the basemap is real, labelled
// context rather than a claim about the city image. So the basemap stays and
// the OSM evidence is drawn over it with a casing for legibility.
test('city image keeps the basemap instead of blanking the pane', async ({ page }) => {
  await page.route(OVERPASS_PROXY, (route) => route.fulfill({ status: 503, body: 'Unavailable' }))
  let tiles = 0
  page.on('request', (r) => { if (isTileRequest(r.url())) tiles += 1 })

  await page.goto('/')
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await page.getByRole('button', { name: 'Paths', exact: true }).click()
  await expect(page.locator('.city-image-caption').first()).toContainText('Public map data unavailable', { timeout: 20_000 })
  // Fitting the study window moves the camera, so a surviving basemap keeps
  // asking for tiles. A stripped style asks for none.
  await expect.poll(() => tiles, { timeout: 10_000 }).toBeGreaterThan(0)

  // And the copy must be true: it cannot promise an unaffected basemap over a
  // pane that no longer has one.
  await expect(page.locator('.city-image-caption').first()).toContainText('basemap unchanged')
})

test('the paths lens separates a linked street from a detached one', async ({ page }) => {
  // The finding the lens exists for: a long line that the city does not join.
  // Geometry is built so the verdict is determined by the junctions and cannot
  // be passed by a change of copy — one isolated spine, one well-crossed street.
  const spine = Array.from({ length: 120 }, (_, i) => ({
    type: 'way', id: 2_000 + i, tags: { highway: 'secondary', name: 'Isolated Spine' },
    geometry: [{ lat: 13.740 + i * 1e-4, lon: 100.480 }, { lat: 13.740 + (i + 1) * 1e-4, lon: 100.480 }],
  }))
  const crossed: Record<string, unknown>[] = [{
    type: 'way', id: 5_000, tags: { highway: 'secondary', name: 'Main Street' },
    geometry: [{ lat: 13.760, lon: 100.490 }, { lat: 13.760, lon: 100.500 }],
  }]
  // 102m apart, so eight distinct junction places rather than one merged blob.
  for (let i = 0; i < 8; i += 1) {
    crossed.push({
      type: 'way', id: 5_100 + i, tags: { highway: 'tertiary', name: `Cross ${i}` },
      geometry: [{ lat: 13.759, lon: 100.4905 + i * 1e-3 }, { lat: 13.761, lon: 100.4905 + i * 1e-3 }],
    })
  }
  await page.route(OVERPASS_PROXY, async (route) => {
    await route.fulfill({ json: {
      osm3s: { timestamp_osm_base: '2026-10-15T00:00:00Z' },
      elements: [...spine, ...crossed],
    } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await page.getByRole('button', { name: 'Paths', exact: true }).click()
  // The split lives in the form strip, once for the whole comparison. The
  // primary pane's caption must not repeat it — two copies of one number on one
  // screen is spatial hallucination, and this asserts the strip owns it.
  const form = page.locator('.form-panel').first()
  await expect(form).toContainText('1 linked · 8 sparse · 1 detached')
  const caption = page.locator('.city-image-caption').first()
  await expect(caption).not.toContainText('named path')
  // The evidence travels with the verdict, and the citation is Lynch's own.
  await expect(caption).toContainText('Junctions of four branches or more are marked in red')
  await expect(caption).toContainText('Lynch 1960, p.56–61')
})

test('the nodes lens separates a junction that works from one you could find', async ({ page }) => {
  // Scollay Square against Copley Square, built from geometry so the verdict is
  // determined by junctions and surrounding names, not by copy.
  const hub = { lat: 13.756, lon: 100.501 }
  const star = [
    { type: 'way', id: 3_000, tags: { highway: 'secondary', name: 'Alpha Road' }, geometry: [{ lat: hub.lat, lon: hub.lon - 0.01 }, hub] },
    { type: 'way', id: 3_001, tags: { highway: 'secondary', name: 'Beta Road' }, geometry: [hub, { lat: hub.lat, lon: hub.lon + 0.01 }] },
    { type: 'way', id: 3_002, tags: { highway: 'tertiary', name: 'Gamma Road' }, geometry: [hub, { lat: hub.lat + 0.01, lon: hub.lon }] },
  ]
  // A plain two-way crossing with nothing nameable near it. Placed clear of the
  // star's Gamma arm, which otherwise crosses it and makes a third junction.
  const plainCross = [
    { type: 'way', id: 3_100, tags: { highway: 'secondary', name: 'Delta Road' }, geometry: [{ lat: 13.769, lon: 100.488 }, { lat: 13.769, lon: 100.494 }] },
    { type: 'way', id: 3_101, tags: { highway: 'secondary', name: 'Epsilon Road' }, geometry: [{ lat: 13.763, lon: 100.491 }, { lat: 13.775, lon: 100.491 }] },
  ]
  await page.route(OVERPASS_PROXY, async (route) => {
    await route.fulfill({ json: {
      osm3s: { timestamp_osm_base: '2026-10-15T00:00:00Z' },
      elements: [...star, ...plainCross],
    } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await page.getByRole('button', { name: 'Nodes', exact: true }).click()
  // The junction count and the shapeless finding belong to the strip, which
  // renders once per comparison; the primary caption carries the reading note
  // only, so the number cannot appear twice on one screen.
  const form = page.locator('.form-panel').first()
  await expect(form).toContainText('1 do real work with nothing to name')
  const caption = page.locator('.city-image-caption').first()
  await expect(caption).not.toContainText('junctions ·')
  // The citation is Lynch's, and the inversion is stated rather than implied.
  await expect(caption).toContainText('Scollay Square')
  await expect(caption).toContainText('Functional importance and image strength are different quantities')
})

test('the form readout shows all five elements at once, in Lynch’s vocabulary', async ({ page }) => {
  // The five lenses each answer one question about one element. Learning a city
  // needs the whole profile visible at the same time.
  const hub = { lat: 13.756, lon: 100.501 }
  await page.route(OVERPASS_PROXY, async (route) => {
    await route.fulfill({ json: {
      osm3s: { timestamp_osm_base: '2026-10-15T00:00:00Z' },
      elements: [
        { type: 'way', id: 1, tags: { highway: 'secondary', name: 'Alpha Road' }, geometry: [{ lat: hub.lat, lon: hub.lon - 0.01 }, hub] },
        { type: 'way', id: 2, tags: { highway: 'secondary', name: 'Beta Road' }, geometry: [hub, { lat: hub.lat, lon: hub.lon + 0.01 }] },
        { type: 'way', id: 3, tags: { highway: 'tertiary', name: 'Gamma Road' }, geometry: [hub, { lat: hub.lat + 0.01, lon: hub.lon }] },
        // ~5.5km away, so the junction has three paths meeting it and nothing
        // nameable around it: Scollay, not Copley.
        { type: 'node', id: 4, tags: { historic: 'memorial', name: 'Old Column' }, lat: hub.lat + 0.05, lon: hub.lon },
        { type: 'node', id: 5, tags: { tourism: 'attraction', name: 'Riverside Hall' }, lat: hub.lat + 0.052, lon: hub.lon },
        { type: 'node', id: 6, tags: { place: 'neighbourhood', name: 'Old Quarter' }, lat: hub.lat + 0.002, lon: hub.lon },
      ],
    } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await page.getByRole('button', { name: 'Paths', exact: true }).click()
  const form = page.locator('.form-panel').first()
  await expect(form).toContainText('PATHS')
  await expect(form).toContainText('EDGES')
  await expect(form).toContainText('DISTRICTS')
  await expect(form).toContainText('NODES')
  await expect(form).toContainText('LANDMARKS')
  // Every row cites where its vocabulary comes from.
  await expect(form).toContainText('Lynch p.63–64')
  // Three paths meet here and there is nothing nameable nearby: shapeless.
  await expect(form).toContainText('1 do real work with nothing to name')
  // And it refuses to score the city.
  await expect(form).toContainText('No score is given')
  // The reading band used to end "OSM proxies; coverage varies", repeating the
  // form strip's provenance line 40px above it. The caveat now lives in exactly
  // one place — this assertion is what stops it being deleted from both.
  await expect(form).toContainText('OpenStreetMap candidates, not residents’ mental maps')
  await expect(page.locator('.city-image-reading')).toContainText('Kevin Lynch, 1960')
  await expect(page.locator('.city-image-reading')).not.toContainText('OSM proxies')
  // One panel for the whole comparison, however many panes are open. Rendered
  // per pane it was N copies of one city-level fact.
  await expect(page.locator('.form-panel')).toHaveCount(1)
})

test('a second pane keeps its counts when the strip already owns the first', async ({ page }) => {
  // The primary pane drops its count because the surface strip prints that
  // city's split. A secondary pane has no strip describing it, so suppressing
  // its count too would orphan the second city's evidence entirely — the repair
  // must remove duplication without removing data.
  const hub = { lat: 13.756, lon: 100.501 }
  await page.route(OVERPASS_PROXY, async (route) => {
    await route.fulfill({ json: {
      osm3s: { timestamp_osm_base: '2026-10-15T00:00:00Z' },
      elements: [
        { type: 'way', id: 1, tags: { highway: 'secondary', name: 'Alpha Road' }, geometry: [{ lat: hub.lat, lon: hub.lon - 0.01 }, hub] },
        { type: 'way', id: 2, tags: { highway: 'secondary', name: 'Beta Road' }, geometry: [hub, { lat: hub.lat, lon: hub.lon + 0.01 }] },
        { type: 'way', id: 3, tags: { highway: 'tertiary', name: 'Gamma Road' }, geometry: [hub, { lat: hub.lat + 0.01, lon: hub.lon }] },
        { type: 'node', id: 4, tags: { historic: 'memorial', name: 'Old Column' }, lat: hub.lat + 0.05, lon: hub.lon },
        { type: 'node', id: 5, tags: { tourism: 'attraction', name: 'Riverside Hall' }, lat: hub.lat + 0.052, lon: hub.lon },
        { type: 'node', id: 6, tags: { place: 'neighbourhood', name: 'Old Quarter' }, lat: hub.lat + 0.002, lon: hub.lon },
      ],
    } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await page.getByRole('button', { name: 'Paths', exact: true }).click()
  // Two panes means two captions. The first omits the count; the second keeps it.
  const captions = page.locator('.city-image-caption')
  await expect(captions).toHaveCount(2)
  await expect(captions.nth(0)).not.toContainText('named path')
  await expect(captions.nth(1)).toContainText('named path')
})

test('the form strip never strands a reading in a half-empty row', async ({ page }) => {
  // Five readings — Lynch's five elements — and the strip laid them out with
  // `repeat(auto-fit, minmax(190px, 1fr))`, so the column count came from the
  // WIDTH rather than from the count. Between 844px and 1051px that chose
  // four columns, and the fifth reading sat alone in a row of three empty
  // cells: a hole, not a rhythm.
  //
  // The count decides now. Five columns when five columns can hold a real
  // reading, five rows when they cannot — and never a partial row.
  const hub = { lat: 13.756, lon: 100.501 }
  await page.route(OVERPASS_PROXY, async (route) => {
    await route.fulfill({ json: {
      osm3s: { timestamp_osm_base: '2026-10-15T00:00:00Z' },
      elements: [
        { type: 'way', id: 1, tags: { highway: 'primary', name: 'Alpha Road' }, geometry: [{ lat: hub.lat, lon: hub.lon - 0.01 }, hub] },
        { type: 'node', id: 2, tags: { place: 'neighbourhood', name: 'Old Quarter' }, lat: hub.lat, lon: hub.lon },
      ],
    } })
  })

  for (const width of [1440, 1024, 960, 900, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await page.getByRole('button', { name: 'City image', exact: true }).click()
  await page.getByRole('button', { name: 'Paths', exact: true }).click()
    await expect(page.locator('.form-strip')).toBeVisible()

    const grid = await page.locator('.form-strip').evaluate((strip) => {
      const cells = [...strip.children].map((c) => {
        const r = c.getBoundingClientRect()
        return { label: (c.textContent || '').trim().slice(0, 12), top: Math.round(r.top), x: Math.round(r.x) }
      })
      const rows = new Map<number, number>()
      for (const c of cells) rows.set(c.top, (rows.get(c.top) ?? 0) + 1)
      return { cells, rowSizes: [...rows.entries()].map(([top, n]) => ({ top, n })) }
    })

    expect(grid.cells.length, `width ${width}: the strip lost a reading`).toBe(5)
    const firstRow = grid.rowSizes[0].n
    for (const row of grid.rowSizes) {
      // A row is either the whole strip or a complete row of readings. The
      // defect was a row holding one reading and three empty cells.
      expect(row.n, `width ${width}: a row holds ${row.n} of 5 readings`).toBe(firstRow)
    }
    // Five readings: one row of five, or five rows of one. Nothing between.
    expect([1, 5], `width ${width}: the strip is ${grid.rowSizes.length} rows`).toContain(grid.rowSizes.length)
  }
})
