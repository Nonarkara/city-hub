import { expect, test } from '@playwright/test'
import { computeInsightCards } from '../src/lib/insight-cards'
import type { DistrictSummary } from '../src/hooks/useDistrictData'

function makeDistrict(name_en: string, name_th: string, complaint_count: number): DistrictSummary {
  return {
    name_en,
    name_th,
    complaint_count,
    vulnerability_score: 50,
    risk_level: 'moderate',
    population: 100_000,
    area_km2: 20,
    dominant_issue: 'road',
    top_issues: [],
    coordinates: [100.5, 13.75],
    open_count: complaint_count,
    in_progress_count: 0,
    resolved_count: 0,
    avg_resolution_hours: 12,
    elderly_pct: 10,
    density: 5000,
    green_m2_per_capita: 5,
    flood_prone_score: 20,
  } as unknown as DistrictSummary
}

test('district outlier uses real multiple and percent above average, not count or z*100', () => {
  const districts: DistrictSummary[] = [
    ...Array.from({ length: 14 }, (_, i) => makeDistrict(`Dist${i}`, `เขต${i}`, 10)),
    makeDistrict('Chatuchak', 'จตุจักร', 40),
  ]
  // avg = (140 + 40) / 15 = 12 → ratio = 40 / 12 = 3.33×, pctAbove = 233%
  const cards = computeInsightCards({
    districts,
    alerts: [],
    anomalies: [],
    pm25History: [],
    aqiHistory: [],
    traffyCounts: [],
    currentPM25: 10,
    currentAQI: 30,
    weatherTemp: 30,
    weatherWind: 10,
    floodCount: 0,
  })
  const outlier = cards.find((c) => c.type === 'outlier' && c.districtId === 'จตุจักร')!
  expect(outlier).toBeTruthy()
  expect(outlier.headline).toContain('3.3× normal complaint volume')
  expect(outlier.headline).not.toContain('40x')
  expect(outlier.actionDraft).toContain('233%')
})

test('WHO PM2.5 benchmark distinguishes 24h mean from qualified single-point reading', () => {
  const instantCards = computeInsightCards({
    districts: [],
    alerts: [],
    anomalies: [],
    pm25History: [],
    aqiHistory: [],
    traffyCounts: [],
    currentPM25: 60, // 4× WHO 24h guideline, single reading only
    currentAQI: 150,
    weatherTemp: 30,
    weatherWind: 10,
    floodCount: 0,
  })
  const instant = instantCards.find((c) => c.type === 'benchmark')!
  expect(instant.headline).toMatch(/Instant PM2\.5/)
  expect(instant.detail).toMatch(/Single-point reading/)
  expect(instant.severity).toBe('high') // capped for single-point reading
  expect(instant.confidence).toBeLessThan(0.8)

  const meanCards = computeInsightCards({
    districts: [],
    alerts: [],
    anomalies: [],
    pm25History: Array.from({ length: 24 }, () => 75), // 5× WHO 24h guideline
    aqiHistory: [],
    traffyCounts: [],
    currentPM25: 75,
    currentAQI: 160,
    weatherTemp: 30,
    weatherWind: 10,
    floodCount: 0,
  })
  const sustained = meanCards.find((c) => c.type === 'benchmark')!
  expect(sustained.headline).toMatch(/24h mean is 5\.0× WHO 24h guideline/)
  expect(sustained.severity).toBe('critical')
})
