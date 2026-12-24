import { expect, test } from '@playwright/test'
import { PbfWriter } from 'pbf'
import { follow, fresh, pace, readGtfsRealtime, readTallinn, readTaxis, readVilnius, type Mover } from '../src/data/live-fleet'

const now = Date.UTC(2026, 11, 24, 3, 40, 0)
const at = (id: string, metresEast: number, seconds: number): Mover => ({ id, lat: 1, lng: metresEast / 111_320, at: now + seconds * 1000 })

test('GTFS-realtime: place, time and vehicle number are read, the rest is skipped', async () => {
  const w = new PbfWriter()
  w.writeMessage(1, (_: unknown, p: PbfWriter) => p.writeStringField(1, '2.0'), null)
  w.writeMessage(2, (_: unknown, p: PbfWriter) => {
    p.writeStringField(1, 'entity')
    p.writeMessage(4, (_v: unknown, v: PbfWriter) => {
      v.writeMessage(2, (_p: unknown, q: PbfWriter) => { q.writeFloatField(1, 50.08); q.writeFloatField(2, 14.42); q.writeFloatField(3, 116) }, null)
      v.writeVarintField(5, now / 1000)
      v.writeMessage(8, (_d: unknown, d: PbfWriter) => d.writeStringField(1, 'tram-8758'), null)
    }, null)
  }, null)
  const [m] = await readGtfsRealtime(w.finish())
  expect(m).toMatchObject({ id: 'tram-8758', at: now })
  expect([m.lat, m.lng].map((v) => v.toFixed(2))).toEqual(['50.08', '14.42'])
})

test('Vilnius gives the time as seconds since local midnight, also just past midnight', () => {
  const head = 'Transportas,Marsrutas,ReisoID,MasinosNumeris,Ilguma,Platuma,Greitis,Azimutas,ReisoPradziaMinutemis,NuokrypisSekundemis,MatavimoLaikas,\n'
  const [m] = readVilnius(`${head}Autobusai,120,1,575,25351182,54791641,11,164,327,4,20390,`, now) // 05:39:50 in Vilnius
  expect(m).toEqual({ id: '575', lng: 25.351182, lat: 54.791641, at: now - 10_000 })
  const [late] = readVilnius(`${head}Autobusai,120,1,575,25351182,54791641,11,164,327,4,86395,`, Date.UTC(2026, 11, 23, 22, 0, 5))
  expect(Date.UTC(2026, 11, 23, 22, 0, 5) - late.at).toBe(10_000)
  expect(() => readVilnius('a,b\n1,2', now)).toThrow()
})

test('Tallinn: millionths of a degree, longitude first, and as old as the file', () => {
  expect(readTallinn('3,T6,24762260,59433570,,137,503,Z,21,Suur-Paala', now)).toEqual([{ id: '3-503', lng: 24.76226, lat: 59.43357, at: now }])
})

test('a feed that has stopped is a failure, not an empty city', () => {
  expect(fresh([at('a', 0, -20), at('b', 0, -900)], now).map((m) => m.id)).toEqual(['a'])
  expect(() => fresh([at('a', 0, -900)], now)).toThrow()
  expect(() => fresh([], now)).toThrow()
})

test('speed counts the stops, leaves out what is parked, and waits for enough vehicles', () => {
  // 100 m in the first half minute, then a stop, then 100 m more.
  const read = (k: number) => [0, 1, 2, 3, 4].map((v) => at(`v${v}`, [0, 100, 100, 200][k], k * 30)).concat(at('parked', 0, k * 30))
  let tracks = follow(new Map(), read(0))
  expect(pace(tracks.values())).toBeNull()
  tracks = follow(tracks, read(1))
  expect(pace(tracks.values())).toBeNull() // half a minute is too short to tell a red light from a depot
  tracks = follow(tracks, read(2))
  expect(pace(tracks.values())!).toBeCloseTo(6, 1) // 100 m in a minute
  tracks = follow(tracks, read(3))
  expect(pace(tracks.values())!).toBeCloseTo(8, 1)
  expect(pace([...tracks.values()].slice(0, 4))).toBeNull()
})

test('a jump across town starts a new track, and a vehicle that leaves is forgotten', () => {
  const tracks = follow(follow(new Map(), [at('a', 0, 0), at('b', 0, 0)]), [at('a', 5000, 20)])
  expect([...tracks.keys()]).toEqual(['a'])
  expect(tracks.get('a')).toHaveLength(1)
})

test('taxis without names are never joined into journeys', () => {
  const read = (time: string, lng: number) => readTaxis({ features: [{ geometry: { coordinates: Array.from({ length: 1500 }, (): [number, number] => [lng, 1.29]) }, properties: { timestamp: time } }] })
  const tracks = follow(follow(new Map(), read('2026-12-24T11:39:00+08:00', 103.85)), read('2026-12-24T11:40:00+08:00', 103.852))
  expect(tracks.size).toBe(1500)
  expect([...tracks.values()].every((t) => t.length === 1)).toBe(true)
})

test('a taxi reading with most of the island missing is a broken feed, not an empty street', () => {
  expect(() => readTaxis({ features: [{ geometry: { coordinates: Array.from({ length: 1494 }, (): [number, number] => [103.7, 1.31]) }, properties: { timestamp: '2026-12-24T12:54:44+08:00' } }] })).toThrow()
})
