/**
 * Cooked layers a reader can take away: building outlines with height and
 * height source, streets tagged by the minute they are reached, transit stops.
 * Missing values stay null. Nothing is filled in.
 */
import type { CityConfig } from '../config/cities'
import { fetchFormBuildings, FORM_WINDOW_M, sideOf, type FormBuildings } from '../data/city-form'
import { fetchCityStops, type CityStops, type CityWalk } from '../data/city-walk'
import { fetchCityWalk } from '../data/city-syntax'

export const APP_VERSION = '0.9.4'

export interface CityCooked {
  city: Pick<CityConfig, 'id' | 'name' | 'center' | 'side'>
  buildings: FormBuildings | null
  walk: CityWalk | null
  stops: CityStops | null
}

export interface CookedMeta {
  source: string | null
  release: string | null
  date: string | null
  centre: [number, number] | null
  square_size: number | null
  app_version: string
  caveats: string[]
}

const caveatsFor = (row: CityCooked): string[] => {
  const caveats = [
    row.city.side ? `${row.city.name}: buildings in one ${row.city.side} × ${row.city.side} m square; streets and stops in the 2 × 2 km around the same point.` : 'One 2 × 2 km square, not the whole city.',
    'A missing height, minute or coordinate stays null.',
  ]
  if (!row.buildings) caveats.push(`${row.city.name}: building outlines could not be read.`)
  if (!row.walk) caveats.push(`${row.city.name}: street network could not be read.`)
  if (!row.stops) caveats.push(`${row.city.name}: transit stops could not be read.`)
  if (row.buildings && row.buildings.coverage.unknown) {
    caveats.push(`${row.city.name}: ${row.buildings.coverage.unknown} buildings have no height on record.`)
  }
  return caveats
}

function buildingFeatures(row: CityCooked): GeoJSON.Feature[] {
  if (!row.buildings) return []
  return row.buildings.solids.features.map((f) => {
    const p = f.properties ?? {}
    const h = typeof p.h === 'number' && Number.isFinite(p.h) && p.h > 0 ? p.h : null
    return {
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        city: row.city.id,
        layer: 'building',
        height: h,
        height_source: h === null ? null : (typeof p.src === 'string' ? p.src : null),
        height_by: typeof p.by === 'string' ? p.by : null,
        name: typeof p.name === 'string' ? p.name : null,
      },
    }
  })
}

function streetFeatures(row: CityCooked): GeoJSON.Feature[] {
  if (!row.walk) return []
  return row.walk.streets.features.map((f) => ({
    type: 'Feature',
    geometry: f.geometry,
    properties: {
      city: row.city.id,
      layer: 'street',
      minute: typeof f.properties?.t === 'number' ? f.properties.t : null,
    },
  }))
}

function stopFeatures(row: CityCooked): GeoJSON.Feature[] {
  if (!row.stops) return []
  return row.stops.points.features.map((f) => ({
    type: 'Feature',
    geometry: f.geometry,
    properties: {
      city: row.city.id,
      layer: 'stop',
      name: typeof f.properties?.name === 'string' ? f.properties.name : null,
      station: f.properties?.big === true ? true : f.properties?.big === false ? false : null,
    },
  }))
}

export function cookedGeoJSON(rows: CityCooked[], exportedOn: string): GeoJSON.FeatureCollection & { properties: CookedMeta & { cities: Array<CookedMeta & { id: string; name: string }> } } {
  const cities = rows.map((row) => {
    const release = [...new Set([row.buildings?.coverage.osmDate, row.walk?.release].filter(Boolean))].join(' / ') || null
    return {
      id: row.city.id,
      name: row.city.name,
      source: row.buildings || row.walk || row.stops ? 'Overture Maps + OpenStreetMap' : null,
      release,
      date: exportedOn,
      centre: row.city.center ?? null,
      square_size: sideOf(row.city),
      app_version: APP_VERSION,
      caveats: caveatsFor(row),
    }
  })
  const releases = [...new Set(cities.map((c) => c.release).filter((r): r is string => !!r))]
  return {
    type: 'FeatureCollection',
    properties: {
      source: cities.some((c) => c.source) ? 'Overture Maps + OpenStreetMap' : null,
      release: releases.length === 1 ? releases[0] : releases.length ? releases.join(' / ') : null,
      date: exportedOn,
      centre: rows.length === 1 ? rows[0].city.center : null,
      square_size: new Set(rows.map((r) => sideOf(r.city))).size > 1 ? null : rows.length ? sideOf(rows[0].city) : FORM_WINDOW_M,
      app_version: APP_VERSION,
      caveats: [
        'Cooked layers from the city hub: building outlines, streets by minute reached, transit stops.',
        ...new Set(cities.flatMap((c) => c.caveats)),
      ],
      cities,
    },
    features: rows.flatMap((row) => [...buildingFeatures(row), ...streetFeatures(row), ...stopFeatures(row)]),
  }
}

export async function readCityCooked(city: Pick<CityConfig, 'id' | 'name' | 'center' | 'side'>): Promise<CityCooked> {
  const [buildings, walk, stops] = await Promise.all([
    fetchFormBuildings(city).catch(() => null),
    fetchCityWalk(city).catch(() => null),
    fetchCityStops(city).catch(() => null),
  ])
  return { city, buildings, walk, stops }
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
