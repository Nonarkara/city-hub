import { expect, test } from '@playwright/test'
import { CITIES } from '../src/config/cities'
import { buildCompareSummary } from '../src/lib/compare-summary'
import type { CitySyntax } from '../src/lib/space-syntax'
import type { FormBuildings, FormGreen } from '../src/data/city-form'
import type { CityShade } from '../src/data/city-shade'
import type { CityWalk } from '../src/data/city-walk'

const bkk = CITIES.find((c) => c.id === 'bangkok')!
const kranj = CITIES.find((c) => c.id === 'kranj')!

test('compare summary reports combined Ground + On top stack, progress, and honest caveats', () => {
  const syntaxBkk = { top10: 42, turns: 1.8 } as unknown as CitySyntax
  const bldBkk = { builtPct: 38.4, count: 12000 } as unknown as FormBuildings

  const partial = buildCompareSummary({
    cities: [bkk, kranj],
    paneDataByCity: { bangkok: { syntax: syntaxBkk, buildings: bldBkk } },
    liveByCity: {},
    ground: 'figure',
    over: 'syntax',
    cityElement: null,
    minutes: 10,
    hour: 12,
    shareUrl: 'https://hub.nonarkara.org/?city=bangkok&view=figure&over=syntax',
  })
  expect(partial.stackLabel).toBe('FIGURE-GROUND + SYNTAX')
  expect(partial.progress).toBe('1/2 MEASURED')
  expect(partial.headline).toContain('Bangkok')
  expect(partial.headline).toContain('42%')
  expect(partial.groundSummary?.rows).toEqual([
    { id: 'bangkok', code: bkk.hudClockLabel, value: '38%' },
    { id: 'kranj', code: kranj.hudClockLabel, value: '—' },
  ])
  expect(partial.copyText).toContain('not a count of people')
  expect(partial.copyText).toContain('https://hub.nonarkara.org/?city=bangkok&view=figure&over=syntax')
})

test('compare summary handles move, shade (<50% known omitted), figure, green, and missing satellite', () => {
  const move = buildCompareSummary({
    cities: [bkk, kranj],
    paneDataByCity: {
      bangkok: { walk: { reach: [0, 5, 10, 15, 20, 25, 30], detour: 1.42 } as unknown as CityWalk },
      kranj: { walk: { reach: [0, 8, 16, 24, 32, 40, 52], detour: 1.18 } as unknown as CityWalk },
    },
    liveByCity: {},
    ground: null,
    over: 'move',
    cityElement: null,
    minutes: 6,
    hour: 12,
  })
  expect(move.headline).toContain('Kranj 52% highest, Bangkok 30% lowest')
  expect(move.progress).toBeUndefined()

  const shade = buildCompareSummary({
    cities: [bkk, kranj],
    paneDataByCity: {
      bangkok: { shade: { known: 0.2, day: Array.from({ length: 12 }, () => ({ pct: 90, sun: { altitude: 45 } })) } as unknown as CityShade },
      kranj: { shade: { known: 0.8, day: Array.from({ length: 12 }, () => ({ pct: 18, sun: { altitude: 45 } })) } as unknown as CityShade },
    },
    liveByCity: {},
    ground: 'shade',
    over: null,
    cityElement: null,
    minutes: 10,
    hour: 12,
  })
  // Bangkok has <50% known heights, so only Kranj is cited.
  expect(shade.headline).toContain('Kranj: 18%')
  expect(shade.headline).not.toContain('90%')

  const green = buildCompareSummary({
    cities: [bkk, kranj],
    paneDataByCity: {
      bangkok: { green: { greenPct: 14.2, treePct: 9.1 } as unknown as FormGreen },
      kranj: { green: { greenPct: 48.0, treePct: 26.5 } as unknown as FormGreen },
    },
    liveByCity: {},
    ground: 'green',
    over: null,
    cityElement: null,
    minutes: 10,
    hour: 12,
  })
  expect(green.headline).toContain('Kranj 48% highest, Bangkok 14% lowest')
})
