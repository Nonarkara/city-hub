/**
 * Reality Check Engine — systematic narrative-vs-measurement verdicts.
 *
 * For each topic, compares what sensors measure against what news says,
 * then issues a one-word verdict:
 *   CONFIRMED    — narrative matches reality
 *   UNDERSTATED  — problem exists but media is quiet
 *   OVERSTATED   — panic without basis in data
 *   CALM         — both data and narrative are quiet
 */

import { pm25ToRisk } from './risk'

export type RealityVerdict = 'UNCLEAR' | 'CONFIRMED' | 'UNDERSTATED' | 'OVERSTATED' | 'CALM'

export interface RealityCheckResult {
  topic: string
  narrative: {
    storyCount: number
    tone: number
    headlines: string[]
  }
  measured: {
    value: number | string
    unit: string
    level: 'good' | 'moderate' | 'high' | 'critical'
  }
  verdict: RealityVerdict
  verdictColor: string
  explanation: string
}

const VERDICT_COLOR: Record<RealityVerdict, string> = {
  CONFIRMED:   '#e53935',
  UNDERSTATED: '#fb8c00',
  OVERSTATED:  '#fdd835',
  CALM:        '#8bc34a',
  UNCLEAR:     '#9e9e9e',
}

function computeVerdict(measuredLevel: string, tone: number): RealityVerdict {
  const isBad = measuredLevel === 'critical' || measuredLevel === 'high'
  const isModerate = measuredLevel === 'moderate'
  const isAlarmist = tone < -3
  const isPositive = tone > 0

  if (isBad && isPositive) return 'UNDERSTATED'
  if (isBad && !isPositive) return 'CONFIRMED'
  if (isModerate && isAlarmist) return 'OVERSTATED'
  if (!isBad && isAlarmist) return 'OVERSTATED'
  return 'CALM'
}

/** Build a Reality Check for Air Quality */
export function realityCheckAir(
  pm25: number | null,
  aqi: number | null,
  newsTone: number,
  newsCount: number,
  headlines: string[],
): RealityCheckResult {
  const level = aqi == null ? pm25ToRisk(pm25 ?? 0) : aqi >= 151 ? 'critical' : aqi >= 101 ? 'high' : aqi >= 51 ? 'moderate' : 'good'
  const reading = pm25 != null ? `PM2.5 at ${pm25.toFixed(0)} µg/m³` : `US AQI at ${aqi}`
  const verdict = computeVerdict(level, newsTone)
  return {
    topic: 'Air Quality',
    narrative: { storyCount: newsCount, tone: newsTone, headlines: headlines.slice(0, 3) },
    measured: { value: pm25 ?? aqi ?? 0, unit: pm25 != null ? 'µg/m³' : 'US AQI', level: level as RealityCheckResult['measured']['level'] },
    verdict,
    verdictColor: VERDICT_COLOR[verdict],
    explanation: verdict === 'CONFIRMED'
      ? `${reading} and media tone at ${newsTone.toFixed(1)} — the crisis is real and being reported.`
      : verdict === 'UNDERSTATED'
      ? `${reading} is hazardous, but media tone (${newsTone.toFixed(1)}) is too calm. The public may not be aware.`
      : verdict === 'OVERSTATED'
      ? `Media is alarmist (tone ${newsTone.toFixed(1)}) but ${reading} is not at crisis levels.`
      : `${reading}, ${level === 'good' ? 'within the good range' : 'above the good range'}, and media coverage is calm.`,
  }
}

/** Build a Reality Check for Traffic */
export function realityCheckTraffic(
  congestionAvg: number,
  newsTone: number,
  newsCount: number,
  headlines: string[],
): RealityCheckResult {
  const level = congestionAvg > 0.7 ? 'critical' : congestionAvg > 0.5 ? 'high' : congestionAvg > 0.3 ? 'moderate' : 'good'
  const verdict = computeVerdict(level, newsTone)
  return {
    topic: 'Traffic',
    narrative: { storyCount: newsCount, tone: newsTone, headlines: headlines.slice(0, 3) },
    measured: { value: Math.round(congestionAvg * 100), unit: '% congestion', level: level as RealityCheckResult['measured']['level'] },
    verdict,
    verdictColor: VERDICT_COLOR[verdict],
    explanation: verdict === 'CONFIRMED'
      ? `Congestion at ${Math.round(congestionAvg * 100)}% matches alarmist media coverage.`
      : verdict === 'UNDERSTATED'
      ? `Severe congestion (${Math.round(congestionAvg * 100)}%) but media is not reporting it.`
      : verdict === 'OVERSTATED'
      ? `Media hype about traffic but congestion is only ${Math.round(congestionAvg * 100)}%.`
      : `Traffic is flowing normally at ${Math.round(congestionAvg * 100)}% congestion.`,
  }
}

/** Build a Reality Check for Flooding */
export function realityCheckFlood(
  floodCount: number,
  /** null = the citizen reports did not answer. */
  citizenReports: number | null,
  newsTone: number,
  newsCount: number,
  headlines: string[],
): RealityCheckResult {
  const level = floodCount >= 5 ? 'critical' : floodCount >= 2 ? 'high' : floodCount > 0 ? 'moderate' : 'good'
  // An empty satellite layer cannot overrule anyone: it does not see street
  // flooding. With residents or the news saying otherwise, it is unclear.
  // And one mapped zone is a flood, whatever the tone of the news.
  const verdict = floodCount > 0
    ? (newsTone > 0 ? 'UNDERSTATED' : 'CONFIRMED')
    : citizenReports !== 0 || newsTone < -3 ? 'UNCLEAR' : 'CALM'
  return {
    topic: 'Flooding',
    narrative: { storyCount: newsCount, tone: newsTone, headlines: headlines.slice(0, 3) },
    measured: { value: floodCount, unit: 'zones', level: level as RealityCheckResult['measured']['level'] },
    verdict,
    verdictColor: VERDICT_COLOR[verdict],
    explanation: verdict === 'CONFIRMED'
      ? `${floodCount} flood zone${floodCount === 1 ? '' : 's'} and ${citizenReports ?? 'no reading of'} citizen reports confirm the narrative.`
      : verdict === 'UNDERSTATED'
      ? `${floodCount} flood zone${floodCount === 1 ? '' : 's'} + ${citizenReports ?? 'no reading of'} citizen reports but media is quiet. Residents may be unaware.`
      : verdict === 'UNCLEAR'
      ? `The satellite map shows no flood zones today, but it misses street flooding. ${citizenReports == null ? 'Citizen reports are not answering.' : `${citizenReports} of the latest 50 citizen reports mention flooding.`}`
      : `The satellite map shows no flood zones today. Street flooding can be missed.`,
  }
}

/** Build a Reality Check for Heat */
export function realityCheckHeat(
  heatIndex: number,
  newsTone: number,
  newsCount: number,
  headlines: string[],
): RealityCheckResult {
  const level = heatIndex >= 42 ? 'critical' : heatIndex >= 38 ? 'high' : heatIndex >= 35 ? 'moderate' : 'good'
  const verdict = computeVerdict(level, newsTone)
  return {
    topic: 'Heat',
    narrative: { storyCount: newsCount, tone: newsTone, headlines: headlines.slice(0, 3) },
    measured: { value: heatIndex, unit: '°C feels-like', level: level as RealityCheckResult['measured']['level'] },
    verdict,
    verdictColor: VERDICT_COLOR[verdict],
    explanation: verdict === 'CONFIRMED'
      ? `Heat index at ${heatIndex.toFixed(0)}°C is dangerous and media is reporting it.`
      : verdict === 'UNDERSTATED'
      ? `Extreme heat (${heatIndex.toFixed(0)}°C) but media coverage is insufficient.`
      : verdict === 'OVERSTATED'
      ? `Media heat warnings exceed actual conditions (${heatIndex.toFixed(0)}°C).`
      : `Heat index at ${heatIndex.toFixed(0)}°C is within normal range.`,
  }
}

/** Build a Reality Check for Civic Issues */
export function realityCheckCivic(
  activeComplaints: number,
  newsTone: number,
  newsCount: number,
  headlines: string[],
): RealityCheckResult {
  const level = activeComplaints >= 1000 ? 'critical' : activeComplaints >= 500 ? 'high' : activeComplaints >= 100 ? 'moderate' : 'good'
  const verdict = computeVerdict(level, newsTone)
  return {
    topic: 'Civic Issues',
    narrative: { storyCount: newsCount, tone: newsTone, headlines: headlines.slice(0, 3) },
    measured: { value: activeComplaints, unit: 'open tickets', level: level as RealityCheckResult['measured']['level'] },
    verdict,
    verdictColor: VERDICT_COLOR[verdict],
    explanation: verdict === 'CONFIRMED'
      ? `${activeComplaints} open tickets align with media attention.`
      : verdict === 'UNDERSTATED'
      ? `${activeComplaints} citizen complaints but little media coverage.`
      : verdict === 'OVERSTATED'
      ? `Media focus on civic issues exceeds the ${activeComplaints} open ticket volume.`
      : `Civic complaint volume is low at ${activeComplaints}.`,
  }
}

/** Generate all Reality Checks for a city snapshot */
/** Any reading may be null: it did not answer, and no check is made from it. */
export function generateRealityChecks(ctx: {
  pm25: number | null
  aqi: number | null
  congestionAvg: number | null
  /** null = flood feed unavailable; the flood check is then not made at all. */
  floodCount: number | null
  citizenFloodReports: number | null
  heatIndex: number | null
  /** null = no citywide count is published; the civic check is then not made. */
  activeComplaints: number | null
  newsTone: number
  newsCount: number
  headlines: string[]
}): RealityCheckResult[] {
  return [
    ...(ctx.pm25 == null && ctx.aqi == null ? [] : [realityCheckAir(ctx.pm25, ctx.aqi, ctx.newsTone, ctx.newsCount, ctx.headlines)]),
    ...(ctx.congestionAvg == null ? [] : [realityCheckTraffic(ctx.congestionAvg, ctx.newsTone, ctx.newsCount, ctx.headlines)]),
    ...(ctx.floodCount == null ? [] : [realityCheckFlood(ctx.floodCount, ctx.citizenFloodReports, ctx.newsTone, ctx.newsCount, ctx.headlines)]),
    ...(ctx.heatIndex == null ? [] : [realityCheckHeat(ctx.heatIndex, ctx.newsTone, ctx.newsCount, ctx.headlines)]),
    ...(ctx.activeComplaints == null ? [] : [realityCheckCivic(ctx.activeComplaints, ctx.newsTone, ctx.newsCount, ctx.headlines)]),
  ].filter((r) => r.verdict === 'UNCLEAR' || r.measured.level !== 'good' || r.narrative.storyCount > 0)
}
