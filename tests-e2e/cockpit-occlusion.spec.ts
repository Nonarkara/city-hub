import { expect, test } from '@playwright/test'

// Audit 24 Dec 2026: on the Bangkok cockpit, panels sat on top of controls —
// LIVE INSIGHTS over COPY THE BRIEF, the rail over FEEDS, the city card over the
// timeline, the situation brief over its own buttons, the panels over the map
// credits. A control whose centre is under another element cannot be used.
for (const [width, height] of [[390, 844], [768, 1024], [1024, 768], [1280, 800], [1440, 900]]) {
  test(`nothing covers a control on the cockpit at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
    const exit = page.getByRole('button', { name: /EXIT|Close compare/ }).first()
    if (await exit.count()) await exit.click()
    await expect(page.locator('.split-compare')).toHaveCount(0)
    await expect(page.locator('.sit-brief')).toBeVisible()
    await page.waitForTimeout(1500) // panels slide in

    const covered = await page.evaluate(() => {
      const out: string[] = []
      for (const e of document.querySelectorAll<HTMLElement>('button, a[href], input, summary, select')) {
        const s = getComputedStyle(e), b = e.getBoundingClientRect()
        if (!b.width || !b.height || s.visibility === 'hidden') continue
        const x = b.left + b.width / 2, y = b.top + b.height / 2
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
        // Scrolled out of its own list is not covered.
        let clipped = false
        for (let n = e.parentElement; n; n = n.parentElement) {
          const o = getComputedStyle(n)
          if (/(auto|scroll|hidden)/.test(o.overflowX + o.overflowY)) {
            const r = n.getBoundingClientRect()
            if (y < r.top || y > r.bottom || x < r.left || x > r.right) { clipped = true; break }
          }
        }
        if (clipped) continue
        const top = document.elementFromPoint(x, y)
        if (top && top !== e && !e.contains(top) && !top.contains(e)) {
          out.push(`${e.className || e.tagName} "${(e.textContent ?? '').trim().slice(0, 20)}" under ${top.className || top.tagName}`)
        }
      }
      return out
    })
    expect(covered).toEqual([])

    // Audit 25 Dec 2026: panels on top of panels — the ASEAN strip under the
    // intel bar and the alerts, the 50-districts band under both side panels,
    // the twin's stats running out of the right panel.
    const geometry = await page.evaluate(() => {
      const SEL = '.asean-strip, .intel-dock .intel-bar, .freshness-panel, .sit-brief, .small-multiples-wrap, .disaster-panel, .maplibregl-ctrl-attrib, .city-facts-card, .time-scrubber, .counterpart-strip, .alert-peek, .bottom-strip'
      const els = [...document.querySelectorAll<HTMLElement>(SEL)].filter((e) => {
        const b = e.getBoundingClientRect()
        return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'
      })
      const out: string[] = []
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i].getBoundingClientRect(), c = els[j].getBoundingClientRect()
        const x = Math.min(a.right, c.right) - Math.max(a.left, c.left)
        const y = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top)
        if (x > 1 && y > 1) out.push(`${els[i].className.split(' ')[0]} on ${els[j].className.split(' ')[0]}`)
      }
      const ki = document.querySelector('.ki-stats--6')
      if (ki && ki.scrollWidth > ki.clientWidth + 1) out.push(`ki-stats ${ki.scrollWidth} > ${ki.clientWidth}`)
      const read = document.querySelector('.hud-reading')
      if (read && read.getBoundingClientRect().width < 100) out.push('hud-reading squeezed')
      return out
    })
    expect(geometry).toEqual([])

    // The map has at least 60% of the first screen (audit 25 Dec 2026: 47% on
    // a phone, 19% at 1024 px, 40% at 1440, with the briefing open on load).
    // A point counts as covered when an element at least 60% opaque is on it.
    const share = await page.evaluate(() => {
      let map = 0, n = 0
      for (let y = 2; y < innerHeight; y += 8) for (let x = 2; x < innerWidth; x += 8) {
        n++
        let covered = false
        for (const e of document.elementsFromPoint(x, y)) {
          if (e.tagName === 'CANVAS') break
          for (let k: Element | null = e; k && !k.classList.contains('map-container'); k = k.parentElement) {
            const m = getComputedStyle(k).backgroundColor.match(/[\d.]+/g)
            if (m && (m[3] === undefined ? 1 : +m[3]) >= 0.6) { covered = true; break }
          }
          if (covered) break
        }
        if (!covered) map++
      }
      return map / n
    })
    expect(share).toBeGreaterThanOrEqual(0.6)
  })
}

test('the city brief opens from its tab on desktop and closes again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  const exit = page.getByRole('button', { name: /EXIT|Close compare/ }).first()
  if (await exit.count()) await exit.click()
  const panel = page.locator('aside.alert-panel')
  await expect(panel).toBeHidden()
  await page.getByRole('button', { name: 'Open city brief' }).click()
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: /copy the brief/i })).toBeVisible()
  await page.getByRole('button', { name: 'Close brief' }).click()
  await expect(panel).toBeHidden()
})
