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

test('Tallinn: millionths of a degree, longitude first', () => {
  expect(readTallinn('3,T6,24762260,59433570,,137,503,Z,21,Suur-Paala', now)).toEqual([{ id: '3-503', lng: 24.76226, lat: 59.43357, at: now }])
})

test('a feed that has stopped is a failure, not an empty city', () => {
  expect(fresh([at('a', 0, -20), at('b', 0, -900)], now).map((m) => m.id)).toEqual(['a'])
  expect(() => fresh([at('a', 0, -900)], now)).toThrow()
  expect(() => fresh([], now)).toThrow()
})

test('speed counts the stops, leaves out what is parked, and waits for enough vehicles', () => {
  const read = (k: number) => [0, 1, 2, 3, 4].map((v) => at(`v${v}`, k === 2 ? 100 : k * 100, k * 20)).concat(at('parked', 0, k * 20))
  let tracks = follow(new Map(), read(0))
  expect(pace(tracks.values())).toBeNull()
  tracks = follow(tracks, read(1))
  expect(pace(tracks.values())!).toBeCloseTo(18, 1) // 100 m in 20 s
  tracks = follow(tracks, read(2)) // twenty seconds at a stop
  expect(pace(tracks.values())!).toBeCloseTo(9, 1)
  expect(pace([...tracks.values()].slice(0, 4))).toBeNull()
})

test('a jump across town starts a new track, and a vehicle that leaves is forgotten', () => {
  const tracks = follow(follow(new Map(), [at('a', 0, 0), at('b', 0, 0)]), [at('a', 5000, 20)])
  expect([...tracks.keys()]).toEqual(['a'])
  expect(tracks.get('a')).toHaveLength(1)
})

test('taxis without names are never joined into journeys', () => {
  const read = (time: string, lng: number) => readTaxis({ features: [{ geometry: { coordinates: [[lng, 1.29]] }, properties: { timestamp: time } }] })
  const tracks = follow(follow(new Map(), read('2026-12-24T11:39:00+08:00', 103.85)), read('2026-12-24T11:40:00+08:00', 103.852))
  expect([...tracks.values()].map((t) => t.length)).toEqual([1])
})
