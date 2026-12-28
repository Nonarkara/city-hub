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
      bangkok: { walk: { reach: [0, 5, 10, 15, 20, 25, 30], reachLow: [0, 4, 9, 13, 18, 22, 26], reachHigh: [0, 6, 11, 17, 22, 28, 34], detour: 1.42 } as unknown as CityWalk },
      kranj: { walk: { reach: [0, 8, 16, 24, 32, 40, 52], reachLow: [0, 7, 14, 22, 29, 36, 47], reachHigh: [0, 9, 18, 26, 35, 44, 57], detour: 1.18 } as unknown as CityWalk },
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

test('a city is only called highest or lowest when its range is clear of all the others', () => {
  const cnx = CITIES.find((c) => c.id === 'chiang-mai')!
  const at = (mid: number, low: number, high: number) => ({ walk: { reach: Array(13).fill(mid), reachLow: Array(13).fill(low), reachHigh: Array(13).fill(high), detour: 1.3, starts: 29 } as unknown as CityWalk })
  const say = (b: number[], c: number[], k: number[]) => buildCompareSummary({
    cities: [bkk, cnx, kranj], paneDataByCity: { bangkok: at(b[0], b[1], b[2]), 'chiang-mai': at(c[0], c[1], c[2]), kranj: at(k[0], k[1], k[2]) },
    liveByCity: {}, ground: null, over: 'move', cityElement: null, minutes: 10, hour: 12, shareUrl: 'x',
  }).headline
  expect(say([46, 39, 54], [57, 53, 61], [69, 67, 71])).toContain('Kranj 69% highest, clear of all the others. The lowest reading is 46%')
  expect(say([30, 28, 33], [57, 53, 61], [60, 55, 63])).toContain('Bangkok 30% lowest, clear of all the others. The highest reading is 60%')
  expect(say([46, 39, 54], [57, 53, 61], [60, 55, 63])).toContain('none is called highest or lowest')
  expect(say([30, 28, 33], [57, 53, 61], [69, 67, 71])).toContain('Kranj 69% highest, Bangkok 30% lowest')
})
