import { expect, test } from '@playwright/test'
import { readTmd } from '../src/data/tmd-earthquake'

const quake = (DateTimeUTC: string) => ({ DateTimeUTC, Latitude: '16.8', Longitude: '98.5', Magnitude: '4.6', Depth: '10', OriginThai: 'ประเทศเมียนมา (Myanmar)' })
const now = Date.parse('2026-12-26T00:00:00Z')

test("TMD's list is read, and only the last week of it", () => {
  const events = readTmd({ DailyEarthquakes: [quake('2026-01-01 05:00:00.000'), quake('2026-12-25 16:26:19.000')] }, now)
  expect(events.map((e) => e.datetime)).toEqual(['2026-12-25T16:26:19.000Z'])
  expect(events[0]).toMatchObject({ locationEN: 'Myanmar', nearBangkok: true })
})

test('a reply without the list is a failure, not a quiet week', () => {
  expect(() => readTmd({}, now)).toThrow()
})
