/**
 * CompareDiagrams — compact modular Bento Diagram rail for SplitCompare.
 *
 * Every tile hugs its content, names its claim in the title, and never draws
 * missing data as zero. Diagrams adapt to the active comparison lens:
 * - Satellite (default): paired bars (WHO 9 m² ref), 5-axis radar, X↔Y scatter
 * - Figure-ground: 100% land partition stacks, urban grain scatter, coverage
 * - Green: ESA WorldCover 100% stacks, 300 m green-access bars
 * - Sun: shade and sun height by hour, one line per city
 * - Movement: interactive 1–12 min walk-reach curve, detour bars, fleet status
 * - Space syntax: how much of the movement the busiest streets carry
 * - City image: cross-city Lynch structure bars (paths / edges / nodes / grain)
 */
import { useState } from 'react'
import type { CityConfig } from '../config/cities'
import type { FormBuildings, FormGreen } from '../data/city-form'
import type { CityImage } from '../data/city-image'
import { MAX_MINUTES, WALK_M_PER_MIN, type CityStops, type CityWalk } from '../data/city-walk'
import { SHADE_HOURS, type CityShade } from '../data/city-shade'
import type { WholeImage } from '../data/whole-image'
import type { CitySyntax } from '../lib/space-syntax'
import type { CityAQI } from '../data/openmeteo-aq'
import type { CityWeather } from '../data/openmeteo'
import type { FormLens, Ground, Structure } from '../lib/form-layers'
import { MeasureBoard } from './MeasureBoard'
import { buildCompareSummary, sharedSquare } from '../lib/compare-summary'
import {
  buildCoverBreakdown,
  buildLandPartition,
  buildLynchSummary,
  buildRadarProfiles,
  buildWalkSeries,
  decollideLabels,
  nearGreenShare,
  placeScatterLabels,
  RADAR_AXES,
  scatterBounds,
  SERIES_COLORS,
} from '../lib/compare-diagrams'

export interface CompareSnapshotLite {
  aqi: CityAQI | null
  weather: CityWeather | null
  aqiFetchedAt: number | null
  weatherFetchedAt: number | null
}

export interface CompareMetricLite {
  id: string
  label: string
  shortLabel: string
  unit: string
  value: (city: CityConfig, live: CompareSnapshotLite | null) => number | null
  format: (value: number) => string
}

export interface PaneReadoutData {
  buildings?: FormBuildings | null
  green?: FormGreen | null
  walk?: CityWalk | null
  stops?: CityStops | null
  shade?: CityShade | null
  syntax?: CitySyntax | null
  needs?: import('../data/city-needs').CityNeeds | null
  fleetSummary?: [string, string, string] | null
  image?: CityImage | null
  whole?: WholeImage | null
}

interface CompareDiagramsProps {
  cities: CityConfig[]
  liveByCity: Record<string, CompareSnapshotLite>
  paneDataByCity: Record<string, PaneReadoutData>
  formLens: FormLens | null
  ground?: Ground | null
  over?: Structure | null
  cityElement: string | null
  minutes: number
  onSelectMinutes: (m: number) => void
  hour: number
  onSelectHour: (h: number) => void
  metrics: CompareMetricLite[]
  xMetric: string
  yMetric: string
  onChangeX: (id: string) => void
  onChangeY: (id: string) => void
  correlation: { r: number; n: number; p: number } | null
  correlationPoints: Array<{ city: CityConfig; x: number; y: number }>
  relationshipLabel: (r: number) => string
  highlightedCityId?: string | null
  onHighlightCity?: (cityId: string | null) => void
  onExploreCity?: (cityId: string) => void
}

const fmtShort = (v: number) => (v < 10 ? v.toFixed(1) : `${Math.round(v)}`)

function CityCode({
  cityId,
  code,
  onExploreCity,
  onHighlightCity,
}: {
  cityId?: string
  code: string
  onExploreCity?: (id: string) => void
  onHighlightCity?: (id: string | null) => void
}) {
  if (cityId && onExploreCity) {
    return (
      <button
        type="button"
        className="bento-code bento-code-btn"
        onClick={() => onExploreCity(cityId)}
        onFocus={() => onHighlightCity?.(cityId)}
        onBlur={() => onHighlightCity?.(null)}
        title={`Explore ${code}`}
        aria-label={`Explore ${code}`}
      >
        {code}
      </button>
    )
  }
  return <span className="bento-code">{code}</span>
}

function MagnitudeBars({
  title,
  tag,
  rows,
  maxOverride,
  benchmark,
  highlightedCityId,
  onHighlightCity,
  onExploreCity,
}: {
  title: string
  tag: string
  rows: Array<{ id: string; code: string; color: string; value: number | null; text: string }>
  maxOverride?: number
  benchmark?: { value: number; label: string }
  highlightedCityId?: string | null
  onHighlightCity?: (cityId: string | null) => void
  onExploreCity?: (cityId: string) => void
}) {
  const valid = rows.map((r) => r.value).filter((v): v is number => v !== null && Number.isFinite(v))
  const max = Math.max(maxOverride ?? 0, benchmark?.value ?? 0, ...valid, 1)
  const benchPct = benchmark ? Math.min(100, (benchmark.value / max) * 100) : null
  return (
    <div className="bento-sub">
      <div className="bento-sub-head">
        <span>{title}</span>
        <span className="bento-tag">{tag}</span>
      </div>
      <div className="bento-bars">
        {rows.map((row) => {
          const pct = row.value !== null ? Math.max(2, Math.min(100, (row.value / max) * 100)) : 0
          const active = highlightedCityId === row.id
          return (
            <div
              key={row.id}
              className={`bento-bar-row ${active ? 'bento-row--active' : ''}`}
              onMouseEnter={() => onHighlightCity?.(row.id)}
              onMouseLeave={() => onHighlightCity?.(null)}
            >
              <CityCode cityId={row.id} code={row.code} onExploreCity={onExploreCity} onHighlightCity={onHighlightCity} />
              <span className="bento-track">
                {row.value !== null && (
                  <span className="bento-fill" style={{ width: `${pct}%`, background: row.color }} />
                )}
                {benchPct !== null && (
                  <span
                    className="bento-bench"
                    style={{ left: `${benchPct}%` }}
                    title={benchmark?.label}
                    aria-hidden
                  />
                )}
              </span>
              <span className="bento-val">{row.text}</span>
            </div>
          )
        })}
      </div>
      {benchmark && benchPct !== null && (
        <div className="bento-note">{benchmark.label}</div>
      )}
    </div>
  )
}

function CityRadar({
  cities,
  liveByCity,
}: {
  cities: CityConfig[]
  liveByCity: Record<string, CompareSnapshotLite>
}) {
  const aqiMap: Record<string, number | null> = {}
  for (const c of cities) aqiMap[c.id] = liveByCity[c.id]?.aqi?.usAqi ?? null
  const profiles = buildRadarProfiles(cities, aqiMap)
  const drawn = profiles.filter((p) => p.presentCount >= 3)
  const n = RADAR_AXES.length
  const W = 256
  const H = 166
  const cx = 128
  const cy = 86
  const R = 58
  const pt = (i: number, frac: number): [number, number] => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2
    return [cx + Math.cos(a) * R * frac, cy + Math.sin(a) * R * frac]
  }
  const ringPts = (frac: number) =>
    Array.from({ length: n }, (_, i) => pt(i, frac).map((v) => v.toFixed(1)).join(',')).join(' ')

  return (
    <section className="bento-tile" aria-label="Five-axis structural balance">
      <div className="bento-head">
        <span className="bento-k">PROFILE · 5 AXES</span>
        <span className="bento-tag">0–100 NORM</span>
      </div>
      <h3 className="bento-title">Structural balance across visible cities</h3>
      {drawn.length > 0 ? (
        <>
          <svg className="bento-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Five-axis radar comparing green share, walkability, equality, clean air, and free flow">
            {[0.33, 0.66, 1].map((f) => (
              <polygon key={f} points={ringPts(f)} fill="none" stroke="rgba(247,245,239,0.14)" strokeWidth="0.75" />
            ))}
            {RADAR_AXES.map((axis, i) => {
              const [x, y] = pt(i, 1)
              const [lx, ly] = pt(i, 1.24)
              return (
                <g key={axis.id}>
                  <line x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(247,245,239,0.14)" strokeWidth="0.75" />
                  <text x={lx} y={ly + 3} textAnchor="middle" className="bento-svg-lbl">
                    {axis.shortLabel}
                  </text>
                </g>
              )
            })}
            {drawn.map((profile) => {
              const coords = profile.values.map((val, i) => (val !== null ? pt(i, val / 100) : null))
              const complete = coords.every((c) => c !== null)
              let started = false
              const d = coords
                .map((c) => {
                  if (!c) return ''
                  const cmd = started ? 'L' : 'M'
                  started = true
                  return `${cmd}${c[0].toFixed(1)},${c[1].toFixed(1)}`
                })
                .filter(Boolean)
                .join(' ')
              return (
                <g key={profile.city.id}>
                  {complete ? (
                    <polygon
                      points={coords.map((c) => `${c![0].toFixed(1)},${c![1].toFixed(1)}`).join(' ')}
                      fill={profile.color}
                      fillOpacity="0.14"
                      stroke={profile.color}
                      strokeWidth="1.6"
                    />
                  ) : (
                    <path d={d} fill="none" stroke={profile.color} strokeWidth="1.6" strokeDasharray="3 2" />
                  )}
                  {coords.map((c, i) => c && (
                    <circle key={`${profile.city.id}-${RADAR_AXES[i].id}`} cx={c[0]} cy={c[1]} r="2.6" fill={profile.color}>
                      <title>{profile.city.name} · {RADAR_AXES[i].label}: {Math.round(profile.values[i]!)}/100</title>
                    </circle>
                  ))}
                </g>
              )
            })}
          </svg>
          <div className="bento-legend">
            {drawn.map((p) => (
              <span key={p.city.id} className="bento-leg-item">
                <span className="bento-swatch" style={{ background: p.color }} aria-hidden />
                {p.city.hudClockLabel}
                {p.presentCount < 5 ? ` (${p.presentCount}/5)` : ''}
              </span>
            ))}
          </div>
          <p className="bento-note">
            Missing axes stay blank, never zero. Higher is better; air uses live US AQI.
            {cities.length > 4 && <> Showing first 4 of {cities.length} cities.</>}
            {profiles.some((p) => p.presentCount < 3) && (
              <> Omitted (&lt;3/5 axes): {profiles.filter((p) => p.presentCount < 3).map((p) => p.city.hudClockLabel).join(', ')}.</>
            )}
          </p>
        </>
      ) : (
        <p className="bento-empty">Need at least 3 of 5 metrics per city to draw the profile.</p>
      )}
    </section>
  )
}

function LabeledScatter({
  points,
  xLabel,
  yLabel,
  ariaLabel,
  formatX = (v) => fmtShort(v),
  formatY = (v) => fmtShort(v),
}: {
  points: Array<{ id: string; code: string; name: string; color: string; x: number; y: number }>
  xLabel: string
  yLabel: string
  ariaLabel: string
  formatX?: (v: number) => string
  formatY?: (v: number) => string
}) {
  const W = 256
  const H = 132
  const PL = 36
  const PR = 18
  const PT = 18
  const PB = 30
  const bx = scatterBounds(points.map((p) => p.x))
  const by = scatterBounds(points.map((p) => p.y))
  const sx = (v: number) => PL + ((v - bx.min) / bx.span) * (W - PL - PR)
  const sy = (v: number) => H - PB - ((v - by.min) / by.span) * (H - PT - PB)
  const labelPos = placeScatterLabels(
    points.map((p) => ({ id: p.id, x: sx(p.x), y: sy(p.y), textWidth: Math.max(18, p.code.length * 6) })),
    { left: PL + 2, right: W - 4, top: PT - 2, bottom: H - PB - 2 },
  )

  return (
    <svg className="split-correlation-plot bento-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
      <text x={PL} y={10} className="bento-svg-axis">{yLabel}</text>
      <line x1={PL} y1={H - PB} x2={W - PR} y2={H - PB} stroke="rgba(247,245,239,0.22)" strokeWidth="1" />
      <line x1={PL} y1={PT} x2={PL} y2={H - PB} stroke="rgba(247,245,239,0.22)" strokeWidth="1" />
      <text x={PL} y={H - PB + 11} className="bento-svg-tick">{formatX(bx.min)}</text>
      <text x={W - PR} y={H - PB + 11} textAnchor="end" className="bento-svg-tick">{formatX(bx.max)}</text>
      <text x={PL - 4} y={PT + 6} textAnchor="end" className="bento-svg-tick">{formatY(by.max)}</text>
      <text x={PL - 4} y={H - PB} textAnchor="end" className="bento-svg-tick">{formatY(by.min)}</text>
      <text x={(PL + W - PR) / 2} y={H - 5} textAnchor="middle" className="bento-svg-axis">{xLabel}</text>
      {points.map((p) => {
        const px = sx(p.x)
        const py = sy(p.y)
        const lp = labelPos[p.id] ?? { x: px + 6, y: py + 3, anchor: 'start' as const }
        return (
          <g key={p.id}>
            <circle cx={px} cy={py} r="3.6" fill={p.color} stroke="#04060b" strokeWidth="1">
              <title>{p.name}: {formatX(p.x)}, {formatY(p.y)}</title>
            </circle>
            <text x={lp.x} y={lp.y} textAnchor={lp.anchor} className="bento-svg-code">
              {p.code}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function StackedRow({
  cityId,
  code,
  segments,
  summary,
  highlightedCityId,
  onHighlightCity,
  onExploreCity,
}: {
  cityId?: string
  code: string
  segments: Array<{ id: string; pct: number; color: string; label: string; border?: string }>
  summary: string
  highlightedCityId?: string | null
  onHighlightCity?: (cityId: string | null) => void
  onExploreCity?: (cityId: string) => void
}) {
  const active = Boolean(cityId && highlightedCityId === cityId)
  return (
    <div
      className={`bento-stack-row ${active ? 'bento-row--active' : ''}`}
      onMouseEnter={cityId ? () => onHighlightCity?.(cityId) : undefined}
      onMouseLeave={cityId ? () => onHighlightCity?.(null) : undefined}
    >
      <div className="bento-stack-head">
        <CityCode cityId={cityId} code={code} onExploreCity={onExploreCity} onHighlightCity={onHighlightCity} />
        <span className="bento-val">{summary}</span>
      </div>
      <div className="bento-stack" role="img" aria-label={`${code}: ${summary}`}>
        {segments.map((seg) => seg.pct > 0 && (
          <span
            key={seg.id}
            style={{
              width: `${seg.pct}%`,
              background: seg.color,
              boxShadow: seg.border ? `inset 0 0 0 1px ${seg.border}` : undefined,
            }}
            title={`${seg.label}: ${fmtShort(seg.pct)}%`}
          />
        ))}
      </div>
    </div>
  )
}

function WalkReachChart({
  cities,
  paneDataByCity,
  minutes,
  onSelectMinutes,
}: {
  cities: CityConfig[]
  paneDataByCity: Record<string, PaneReadoutData>
  minutes: number
  onSelectMinutes: (m: number) => void
}) {
  const walkMap: Record<string, CityWalk | null | undefined> = {}
  for (const c of cities) walkMap[c.id] = paneDataByCity[c.id]?.walk
  const series = buildWalkSeries(cities, walkMap)
  const W = 256
  const H = 138
  const PL = 26
  const PR = 34
  const PT = 10
  const PB = 22
  const sx = (m: number) => PL + ((m - 1) / (MAX_MINUTES - 1)) * (W - PL - PR)
  const sy = (pct: number) => H - PB - (pct / 100) * (H - PT - PB)
  const colW = (W - PL - PR) / (MAX_MINUTES - 1)
  const labelYs = decollideLabels(
    series.map((s) => ({ id: s.city.id, y: sy(s.points[s.points.length - 1].pct) + 3 })),
    10,
    PT + 6,
    H - PB + 2,
  )

  return (
    <section className="bento-tile" aria-label="Walking reach curve">
      <div className="bento-head">
        <span className="bento-k">REACH · 1–12 MIN</span>
        <span className="bento-tag">{minutes} MIN · {minutes * WALK_M_PER_MIN} M</span>
      </div>
      <h3 className="bento-title">Share of straight-line circle reached on foot</h3>
      {series.length > 0 ? (
        <>
          <svg className="bento-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Line chart of walking reach percentage from 1 to 12 minutes">
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <line x1={PL} y1={sy(v)} x2={W - PR} y2={sy(v)} stroke="rgba(247,245,239,0.12)" strokeDasharray={v === 50 ? '2 3' : undefined} />
                <text x={PL - 4} y={sy(v) + 3} textAnchor="end" className="bento-svg-tick">{v}%</text>
              </g>
            ))}
            {[1, 4, 8, 12].map((m) => (
              <text key={m} x={sx(m)} y={H - 6} textAnchor="middle" className="bento-svg-tick">{m}m</text>
            ))}
            {/* Active minute cursor */}
            <line x1={sx(minutes)} y1={PT} x2={sx(minutes)} y2={H - PB} stroke="#f99d1b" strokeWidth="1.2" strokeDasharray="2 2" />
            {series.map((s) => {
              const d = s.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.minute).toFixed(1)},${sy(p.pct).toFixed(1)}`).join(' ')
              const last = s.points[s.points.length - 1]
              const cur = s.points.find((p) => p.minute === minutes)
              return (
                <g key={s.city.id}>
                  <path d={d} fill="none" stroke={s.color} strokeWidth="1.8" />
                  {cur && (
                    <circle cx={sx(cur.minute)} cy={sy(cur.pct)} r="3.2" fill={s.color} stroke="#04060b" strokeWidth="1">
                      <title>{s.city.name} at {minutes} min: {fmtShort(cur.pct)}%</title>
                    </circle>
                  )}
                  <text x={W - PR + 4} y={labelYs[s.city.id] ?? sy(last.pct) + 3} className="bento-svg-code" fill={s.color}>
                    {s.city.hudClockLabel}
                  </text>
                </g>
              )
            })}
            {/* Clickable & keyboard-accessible minute columns to scrub all maps from the diagram */}
            {Array.from({ length: MAX_MINUTES }, (_, i) => i + 1).map((m) => (
              <rect
                key={`scrub-${m}`}
                role="button"
                tabIndex={0}
                aria-label={`Jump to ${m} minutes`}
                x={Math.max(PL, sx(m) - colW / 2)}
                y={PT}
                width={colW}
                height={H - PT - PB}
                fill="transparent"
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectMinutes(m)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectMinutes(m)
                  }
                }}
              >
                <title>Jump to {m} min ({m * WALK_M_PER_MIN} m)</title>
              </rect>
            ))}
          </svg>
          <p className="bento-note">Click any minute along the chart to move every map together.</p>
        </>
      ) : (
        <p className="bento-empty">Waiting for street networks to compute walking reach…</p>
      )}
    </section>
  )
}

/** Hours across, one line per city. A gap is an hour with no figure, never zero. */
function HourChart({ series, max, unit, label, hour, onSelectHour, waiting }: {
  series: Array<{ id: string; code: string; name: string; color: string; values: Array<number | null> }>
  max: number; unit: string; label: string; hour: number; onSelectHour: (h: number) => void; waiting: boolean
}) {
  const W = 256, H = 116, PL = 26, PR = 34, PT = 8, PB = 18
  const col = (W - PL - PR) / (SHADE_HOURS.length - 1)
  const sx = (i: number) => PL + i * col
  const sy = (v: number) => H - PB - (v / max) * (H - PT - PB)
  const drawn = series.filter((s) => s.values.some((v) => v !== null))
  if (!drawn.length) return <p className="bento-empty">{waiting ? 'Reading building heights…' : 'No city here has enough known heights.'}</p>
  const lastOf = (values: Array<number | null>) => values.reduce<number>((at, v, i) => (v !== null ? i : at), 0)
  const labelYs = decollideLabels(drawn.map((s) => ({ id: s.id, y: sy(s.values[lastOf(s.values)]!) + 3 })), 10, PT + 6, H - PB + 2)
  const at = SHADE_HOURS.indexOf(hour)
  return (
    <svg className="bento-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[0, max / 2, max].map((v) => (
        <g key={v}>
          <line x1={PL} y1={sy(v)} x2={W - PR} y2={sy(v)} stroke="rgba(247,245,239,0.12)" strokeDasharray={v === max / 2 ? '2 3' : undefined} />
          <text x={PL - 4} y={sy(v) + 3} textAnchor="end" className="bento-svg-tick">{v}{unit}</text>
        </g>
      ))}
      {[7, 10, 13, 16, 18].map((h) => <text key={h} x={sx(h - 7)} y={H - 5} textAnchor="middle" className="bento-svg-tick">{h}</text>)}
      <line x1={sx(at)} y1={PT} x2={sx(at)} y2={H - PB} stroke="#f99d1b" strokeWidth="1.2" strokeDasharray="2 2" />
      {drawn.map((s) => (
        <g key={s.id}>
          <path fill="none" stroke={s.color} strokeWidth="1.8" d={s.values.map((v, i) => (v === null ? '' : `${i && s.values[i - 1] !== null ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`)).join(' ')} />
          {s.values[at] != null && <circle cx={sx(at)} cy={sy(s.values[at]!)} r="3.2" fill={s.color} stroke="#04060b" strokeWidth="1"><title>{s.name}, {hour}:00: {fmtShort(s.values[at]!)}{unit}</title></circle>}
          <text x={W - PR + 4} y={labelYs[s.id]} className="bento-svg-code" style={{ fill: s.color }}>{s.code}</text>
        </g>
      ))}
      {/* For the pointer; the ruler above the maps is the keyboard's way in. */}
      {SHADE_HOURS.map((h, i) => (
        <rect key={h} data-hour={h} x={sx(i) - col / 2} y={PT} width={col} height={H - PT - PB} fill="transparent" style={{ cursor: 'pointer' }}
          onClick={() => onSelectHour(h)} />
      ))}
    </svg>
  )
}

function CompareSummaryTile({
  cities,
  paneDataByCity,
  liveByCity,
  ground,
  over,
  cityElement,
  minutes,
  hour,
  onExploreCity,
  onHighlightCity,
}: {
  cities: CityConfig[]
  paneDataByCity: Record<string, PaneReadoutData>
  liveByCity: Record<string, CompareSnapshotLite>
  ground: Ground | null
  over: Structure | null
  cityElement: string | null
  minutes: number
  hour: number
  onExploreCity?: (cityId: string) => void
  onHighlightCity?: (cityId: string | null) => void
}) {
  const [copied, setCopied] = useState(false)
  const shareUrl = typeof window !== 'undefined' ? window.location.href : undefined
  const summary = buildCompareSummary({
    cities,
    paneDataByCity,
    liveByCity,
    ground,
    over,
    cityElement,
    minutes,
    hour,
    shareUrl,
  })
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(summary.copyText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard blocked in restricted contexts
    }
  }
  return (
    <section className="bento-tile bento-summary-tile" aria-label="Comparative brief">
      <div className="bento-head">
        <span className="bento-k">{summary.stackLabel}</span>
        <button
          type="button"
          className="bento-copy-btn"
          onClick={handleCopy}
          aria-label="Copy comparative brief"
          title="Copy findings, caveats, and link"
        >
          {copied ? 'COPIED' : 'COPY BRIEF'}
        </button>
      </div>
      {/* The count belongs to the sentence above, not to the ground chips below. */}
      <p className="bento-summary-line">{summary.headline}{summary.progress && <span className="bento-tag bento-tag--progress"> {summary.progress}</span>}</p>
      {summary.groundSummary && (
        <div className="bento-ground-row" aria-label={summary.groundSummary.label}>
          <div className="bento-head">
            <span className="bento-tag">{summary.groundSummary.label}</span>
          </div>
          <div className="bento-ground-items">
              {summary.groundSummary.rows.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="bento-ground-chip"
                  onMouseEnter={() => onHighlightCity?.(r.id)}
                  onMouseLeave={() => onHighlightCity?.(null)}
                  onClick={() => onExploreCity?.(r.id)}
                  title={`Explore ${r.code}`}
                >
                  <span>{r.code}</span>
                  <strong>{r.value}</strong>
                </button>
              ))}
          </div>
        </div>
      )}
    </section>
  )
}

export function CompareDiagrams({
  cities,
  liveByCity,
  paneDataByCity,
  formLens,
  ground = null,
  over = null,
  cityElement,
  minutes,
  onSelectMinutes,
  hour,
  onSelectHour,
  metrics,
  xMetric,
  yMetric,
  onChangeX,
  onChangeY,
  correlation,
  correlationPoints,
  relationshipLabel,
  highlightedCityId,
  onHighlightCity,
  onExploreCity,
}: CompareDiagramsProps) {
  const colorFor = (cityId: string) => {
    const idx = cities.findIndex((c) => c.id === cityId)
    return SERIES_COLORS[Math.max(0, idx) % SERIES_COLORS.length]
  }
  const summaryTile = (
    <>
    <CompareSummaryTile
      cities={cities}
      paneDataByCity={paneDataByCity}
      liveByCity={liveByCity}
      ground={ground}
      over={over}
      cityElement={cityElement}
      minutes={minutes}
      hour={hour}
      onExploreCity={onExploreCity}
      onHighlightCity={onHighlightCity}
    />
    <MeasureBoard cities={cities} colorFor={colorFor} />
    </>
  )

  // ── Mode: Figure-ground ───────────────────────────────────────────────────
  if (formLens === 'figure') {
    const partitions = cities.map((c) => ({
      city: c,
      part: buildLandPartition(paneDataByCity[c.id]?.buildings, paneDataByCity[c.id]?.green),
      buildings: paneDataByCity[c.id]?.buildings ?? null,
    }))
    const grainPts = cities.flatMap((c, idx) => {
      const b = paneDataByCity[c.id]?.buildings
      if (!b || b.medianM2 === null || !Number.isFinite(b.perKm2)) return []
      return [{ id: c.id, code: c.hudClockLabel, name: c.name, color: SERIES_COLORS[idx % SERIES_COLORS.length], x: b.perKm2, y: b.medianM2 }]
    })
    return (
      <div className="bento-rail" aria-label="Figure-ground diagrams">
        {summaryTile}
        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">LAND PARTITION</span>
            <span className="bento-tag">{(sharedSquare(cities, null) ?? '500 m and 2 km').toUpperCase().replace(/ M\b/, ' m')}</span>
          </div>
          <h3 className="bento-title">Built vs. green vs. open ground</h3>
          {partitions.some((p) => p.part) ? (
            <>
              <div className="bento-stacks">
                {partitions.map(({ city, part }) => part ? (
                  <StackedRow
                    key={city.id}
                    cityId={city.id}
                    code={city.hudClockLabel}
                    highlightedCityId={highlightedCityId}
                    onHighlightCity={onHighlightCity}
                    onExploreCity={onExploreCity}
                    summary={`${fmtShort(part.builtPct)}% built · ${fmtShort(part.greenPct)}% green`}
                    segments={[
                      { id: 'built', pct: part.builtPct, color: '#04060b', border: 'rgba(247,245,239,0.5)', label: 'Built footprint' },
                      { id: 'green', pct: part.greenPct, color: '#2e6b3e', label: 'Green cover' },
                      { id: 'open', pct: part.openPct, color: '#c8c6be', label: 'Open / streets / water' },
                    ]}
                  />
                ) : (
                  <div key={city.id} className="bento-stack-row">
                    <div className="bento-stack-head">
                      <span className="bento-code">{city.hudClockLabel}</span>
                      <span className="bento-val">— unavailable</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="bento-legend">
                <span className="bento-leg-item"><span className="bento-swatch" style={{ background: '#04060b', outline: '1px solid rgba(247,245,239,0.5)' }} />Built</span>
                <span className="bento-leg-item"><span className="bento-swatch" style={{ background: '#2e6b3e' }} />Green</span>
                <span className="bento-leg-item"><span className="bento-swatch" style={{ background: '#c8c6be' }} />Open</span>
              </div>
            </>
          ) : (
            <p className="bento-empty">Waiting for building outlines and ESA land cover…</p>
          )}
        </section>

        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">URBAN GRAIN</span>
            <span className="bento-tag">OVERTURE</span>
          </div>
          <h3 className="bento-title">Building density vs. typical footprint</h3>
          {grainPts.length >= 2 ? (
            <LabeledScatter
              points={grainPts}
              xLabel="bldg / km²"
              yLabel="median m²"
              ariaLabel="Building density against median footprint area"
              formatX={(v) => Math.round(v).toLocaleString('en')}
              formatY={(v) => `${Math.round(v)}`}
            />
          ) : (
            <p className="bento-empty">Need building outlines from 2+ cities to plot grain.</p>
          )}
        </section>

        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">PROVENANCE</span>
            <span className="bento-tag">OSM + OVERTURE</span>
          </div>
          <div className="bento-kv-list">
            {partitions.map(({ city, buildings }) => (
              <div
                key={city.id}
                className={`bento-kv ${highlightedCityId === city.id ? 'bento-row--active' : ''}`}
                onMouseEnter={() => onHighlightCity?.(city.id)}
                onMouseLeave={() => onHighlightCity?.(null)}
              >
                <CityCode cityId={city.id} code={city.hudClockLabel} onExploreCity={onExploreCity} onHighlightCity={onHighlightCity} />
                <span>{buildings ? `${buildings.count.toLocaleString('en')} bldg` : '—'}</span>
                <span className="bento-muted">{buildings ? `${Math.round(buildings.tracedPct)}% ML` : 'no data'}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    )
  }

  // ── Mode: Green ───────────────────────────────────────────────────────────
  if (formLens === 'green') {
    const covers = cities.map((c) => ({
      city: c,
      bd: buildCoverBreakdown(paneDataByCity[c.id]?.green),
      near: nearGreenShare(paneDataByCity[c.id]?.buildings, paneDataByCity[c.id]?.green),
    }))
    return (
      <div className="bento-rail" aria-label="Green cover diagrams">
        {summaryTile}
        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">ESA WORLDCOVER</span>
            <span className="bento-tag">10 M · 2021</span>
          </div>
          <h3 className="bento-title">Tree canopy, low green, and water</h3>
          {covers.some((c) => c.bd) ? (
            <>
              <div className="bento-stacks">
                {covers.map(({ city, bd }) => bd ? (
                  <StackedRow
                    key={city.id}
                    cityId={city.id}
                    code={city.hudClockLabel}
                    highlightedCityId={highlightedCityId}
                    onHighlightCity={onHighlightCity}
                    onExploreCity={onExploreCity}
                    summary={`${fmtShort(bd.treePct)}% trees · ${fmtShort(bd.lowPct)}% low`}
                    segments={[
                      { id: 'tree', pct: bd.treePct, color: '#2e6b3e', label: 'Trees' },
                      { id: 'low', pct: bd.lowPct, color: '#96b870', label: 'Grass & shrubs' },
                      { id: 'water', pct: bd.waterPct, color: '#b0c8d4', label: 'Water' },
                      { id: 'other', pct: bd.otherPct, color: '#3b3d42', label: 'Built & bare' },
                    ]}
                  />
                ) : (
                  <div key={city.id} className="bento-stack-row">
                    <div className="bento-stack-head">
                      <span className="bento-code">{city.hudClockLabel}</span>
                      <span className="bento-val">— no cover</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="bento-legend">
                <span className="bento-leg-item"><span className="bento-swatch" style={{ background: '#2e6b3e' }} />Trees</span>
                <span className="bento-leg-item"><span className="bento-swatch" style={{ background: '#96b870' }} />Low</span>
                <span className="bento-leg-item"><span className="bento-swatch" style={{ background: '#b0c8d4' }} />Water</span>
                <span className="bento-leg-item"><span className="bento-swatch" style={{ background: '#3b3d42' }} />Other</span>
              </div>
            </>
          ) : (
            <p className="bento-empty">Waiting for ESA WorldCover tiles…</p>
          )}
        </section>

        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">ACCESS · 300 M</span>
            <span className="bento-tag">≥ 0.5 HA</span>
          </div>
          <h3 className="bento-title">Buildings within 300 m of substantial green</h3>
          <MagnitudeBars
            title="Share of footprints"
            tag="ESA + OVERTURE"
            maxOverride={100}
            highlightedCityId={highlightedCityId}
            onHighlightCity={onHighlightCity}
            onExploreCity={onExploreCity}
            rows={covers.map(({ city, near }, idx) => ({
              id: city.id,
              code: city.hudClockLabel,
              color: SERIES_COLORS[idx % SERIES_COLORS.length],
              value: near,
              text: near !== null ? `${fmtShort(near)}%` : '—',
            }))}
          />
          <p className="bento-note">Measures proximity to canopy/green patches, not whether gates are publicly open.</p>
        </section>
      </div>
    )
  }

  // ── Mode: Movement ────────────────────────────────────────────────────────
  if (formLens === 'shade') {
    const days = cities.map((c, i) => ({ id: c.id, code: c.hudClockLabel, name: c.name, color: SERIES_COLORS[i % SERIES_COLORS.length], shade: paneDataByCity[c.id]?.shade }))
    const thin = days.filter((d) => d.shade && d.shade.known < 0.5)
    return (
      <div className="bento-rail" aria-label="Sun and shade diagrams">
        {summaryTile}
        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">SHADE · BY HOUR</span>
            <span className="bento-tag">{hour}:00 LOCAL</span>
          </div>
          <h3 className="bento-title">Open ground the buildings keep in shade</h3>
          <HourChart label="Share of open ground in shade, by hour" unit="%" max={100} hour={hour} onSelectHour={onSelectHour} waiting={days.some((d) => d.shade === undefined)}
            series={days.map((d) => ({ ...d, values: d.shade?.day.map((x) => x.pct) ?? [] }))} />
          <p className="bento-note">Buildings only. Many heights are estimates, unknown ones are assumed 4.5 m, and trees cast none.{thin.length > 0 && ` Left out, under half its heights known: ${thin.map((d) => d.name).join(', ')}.`}</p>
        </section>
        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">SUN HEIGHT · TODAY</span>
            <span className="bento-tag">90° = OVERHEAD</span>
          </div>
          <h3 className="bento-title">A low sun makes long shadows</h3>
          <HourChart label="Height of the sun above the horizon, by hour" unit="°" max={90} hour={hour} onSelectHour={onSelectHour} waiting={days.some((d) => d.shade === undefined)}
            series={days.map((d) => ({ ...d, values: d.shade?.day.map((x) => (x.sun.altitude > 0 ? x.sun.altitude : null)) ?? [] }))} />
          <p className="bento-note">Click any hour to move every map together.</p>
        </section>
      </div>
    )
  }

  if (formLens === 'move') {
    const detourRows = cities.map((c, idx) => {
      const w = paneDataByCity[c.id]?.walk
      return {
        id: c.id,
        code: c.hudClockLabel,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        value: w?.detour ?? null,
        text: w?.detour != null ? `×${w.detour.toFixed(2)}` : '—',
      }
    })
    return (
      <div className="bento-rail" aria-label="Movement diagrams">
        {summaryTile}
        <WalkReachChart
          cities={cities}
          paneDataByCity={paneDataByCity}
          minutes={minutes}
          onSelectMinutes={onSelectMinutes}
        />

        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">FRICTION &amp; DETOUR</span>
            <span className="bento-tag">LOWER = DIRECT</span>
          </div>
          <h3 className="bento-title">Median metres walked per straight metre</h3>
          <MagnitudeBars
            title="Detour ratio"
            tag="×1.0 = STRAIGHT"
            benchmark={{ value: 1.0, label: 'Dashed line = straight-line ideal (×1.0)' }}
            highlightedCityId={highlightedCityId}
            onHighlightCity={onHighlightCity}
            onExploreCity={onExploreCity}
            rows={detourRows}
          />
          <div className="bento-kv-list">
            {cities.map((c) => {
              const stops = paneDataByCity[c.id]?.stops
              const summary = paneDataByCity[c.id]?.fleetSummary
              const fleetText = summary
                ? `${summary[0]} ${summary[1]} · ${summary[2]}`
                : 'no open feed'
              return (
                <div
                  key={c.id}
                  className={`bento-kv ${highlightedCityId === c.id ? 'bento-row--active' : ''}`}
                  onMouseEnter={() => onHighlightCity?.(c.id)}
                  onMouseLeave={() => onHighlightCity?.(null)}
                >
                  <CityCode cityId={c.id} code={c.hudClockLabel} onExploreCity={onExploreCity} onHighlightCity={onHighlightCity} />
                  <span>{stops ? `${stops.count.toLocaleString('en')} stops` : '— stops'}</span>
                  <span className="bento-muted">{fleetText}</span>
                </div>
              )
            })}
          </div>
        </section>
      </div>
    )
  }

  if (formLens === 'syntax') {
    const rows = (value: (x: CitySyntax) => number, text: (v: number) => string) => cities.map((c, idx) => {
      const x = paneDataByCity[c.id]?.syntax
      return { id: c.id, code: c.hudClockLabel, color: SERIES_COLORS[idx % SERIES_COLORS.length], value: x ? value(x) : null, text: x ? text(value(x)) : '—' }
    })
    const drawn = cities.flatMap((c, idx) => { const x = paneDataByCity[c.id]?.syntax; return x ? [{ c, x, color: SERIES_COLORS[idx % SERIES_COLORS.length] }] : [] })
    const px = (k: number) => 24 + (k / 20) * 206, py = (v: number) => 108 - v
    const bars = { highlightedCityId, onHighlightCity, onExploreCity }
    return (
      <div className="bento-rail" aria-label="Space syntax diagrams">
        {summaryTile}
        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">THROUGH MOVEMENT</span>
            <span className="bento-tag">MODEL, 800 M</span>
          </div>
          <h3 className="bento-title">How much of the walking the busiest streets carry</h3>
          <svg className="bento-svg" viewBox="0 0 240 124" role="img" aria-label={`Share of modelled walking distance by share of street length. ${drawn.map(({ c, x }) => `${c.name}: the busiest tenth carries ${Math.round(x.top10)}%`).join('. ')}`}>
            {[0, 50, 100].map((v) => <g key={v}>
              <line x1={24} x2={230} y1={py(v)} y2={py(v)} stroke="rgba(247, 245, 239, 0.14)" />
              <text className="bento-svg-tick" x={20} y={py(v) + 3} textAnchor="end">{v}</text>
            </g>)}
            <line x1={px(0)} x2={px(20)} y1={py(0)} y2={py(100)} stroke="rgba(247, 245, 239, 0.28)" strokeDasharray="2 3" />
            <text className="bento-svg-tick" x={px(16)} y={py(76)} opacity={0.75}>EVEN</text>
            <line x1={px(2)} x2={px(2)} y1={py(100)} y2={py(0)} stroke="var(--fg)" strokeDasharray="2 2" opacity={0.6} />
            {drawn.map(({ c, x, color }) => (
              <polyline
                key={c.id}
                fill="none"
                stroke={color}
                strokeWidth={highlightedCityId === c.id ? 3 : 1.6}
                opacity={highlightedCityId && highlightedCityId !== c.id ? 0.35 : 1}
                style={{ cursor: 'pointer' }}
                points={x.curve.map((v, k) => `${px(k).toFixed(1)},${py(v).toFixed(1)}`).join(' ')}
                onMouseEnter={() => onHighlightCity?.(c.id)}
                onMouseLeave={() => onHighlightCity?.(null)}
              >
                <title>{c.name}: busiest tenth carries {Math.round(x.top10)}% · avg turning {x.turns.toFixed(1)}</title>
              </polyline>
            ))}
            <text className="bento-svg-tick" x={px(2)} y={120} textAnchor="middle">10%</text>
            <text className="bento-svg-axis" x={230} y={120} textAnchor="end">OF LENGTH, BUSIEST FIRST</text>
          </svg>
          <MagnitudeBars title="Walking on the busiest tenth" tag="% OF DISTANCE" maxOverride={100} rows={rows((x) => x.top10, (v) => `${Math.round(v)}%`)} {...bars} />
        </section>
        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">FINDING THE WAY</span>
            <span className="bento-tag">LOWER = PLAINER</span>
          </div>
          <h3 className="bento-title">How much turning to reach a street nearby</h3>
          <MagnitudeBars title="Average turning" tag="RIGHT ANGLES" rows={rows((x) => x.turns, (v) => v.toFixed(1))} {...bars} />
          <MagnitudeBars title="Street pieces within 800 m" tag="ON FOOT" rows={rows((x) => x.near, (v) => Math.round(v).toLocaleString('en'))} {...bars} />
          <p className="bento-note">After Hillier. A piece runs from one junction to the next. Footpaths count, so well-mapped cities show more pieces.</p>
        </section>
      </div>
    )
  }

  // ── Mode: City image (Lynch) ──────────────────────────────────────────────
  if (cityElement === 'all') {
    const bars = (title: string, tag: string, pick: (w: WholeImage) => number) => (
      <MagnitudeBars title={title} tag={tag} highlightedCityId={highlightedCityId} onHighlightCity={onHighlightCity} onExploreCity={onExploreCity} rows={cities.map((c, idx) => {
        const w = paneDataByCity[c.id]?.whole
        return { id: c.id, code: c.hudClockLabel, color: SERIES_COLORS[idx % SERIES_COLORS.length], value: w ? pick(w) : null, text: w ? Math.round(pick(w)).toLocaleString('en') : '—' }
      })} />
    )
    return (
      <div className="bento-rail" aria-label="City image diagrams">
        {summaryTile}
        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">FIVE ELEMENTS</span>
            <span className="bento-tag">4 × 4 KM</span>
          </div>
          <h3 className="bento-title">What each centre gives you to find your way by</h3>
          {bars('Paths', 'KM DRAWN', (w) => w.amount.paths)}
          {bars('Edges', 'KM DRAWN', (w) => w.amount.edges)}
          {bars('Districts', 'NAMED', (w) => w.amount.districts)}
          {bars('Nodes', 'STATIONS, MARKETS', (w) => w.amount.nodes)}
          {bars('Landmarks', 'SIGHTS', (w) => w.amount.landmarks)}
          <p className="bento-note">What volunteers have mapped, not what residents remember. A dual road counts twice.</p>
        </section>
      </div>
    )
  }
  if (cityElement) {
    const summaries = cities.map((c) => ({
      city: c,
      summary: buildLynchSummary(paneDataByCity[c.id]?.image),
    }))
    return (
      <div className="bento-rail" aria-label="City image structural diagrams">
        {summaryTile}
        <section className="bento-tile">
          <div className="bento-head">
            <span className="bento-k">LYNCH STRUCTURE</span>
            <span className="bento-tag">4 × 4 KM OSM</span>
          </div>
          <h3 className="bento-title">Paths, edges, and nodes side by side</h3>
          {summaries.some((s) => s.summary) ? (
            <div className="bento-stacks">
              {summaries.map(({ city, summary }) => {
                if (!summary) {
                  return (
                    <div key={city.id} className="bento-stack-row">
                      <div className="bento-stack-head">
                        <span className="bento-code">{city.hudClockLabel}</span>
                        <span className="bento-val">— waiting</span>
                      </div>
                    </div>
                  )
                }
                const pt = Math.max(1, summary.paths.total)
                const et = Math.max(1, summary.edges.total)
                const nt = Math.max(1, summary.nodes.total)
                return (
                  <div
                    key={city.id}
                    className={`bento-lynch-city ${highlightedCityId === city.id ? 'bento-row--active' : ''}`}
                    onMouseEnter={() => onHighlightCity?.(city.id)}
                    onMouseLeave={() => onHighlightCity?.(null)}
                  >
                    <div className="bento-stack-head">
                      <CityCode cityId={city.id} code={city.hudClockLabel} onExploreCity={onExploreCity} onHighlightCity={onHighlightCity} />
                      <span className="bento-muted">
                        {summary.grained ? `grain ${summary.grainPct}%` : 'no dominant grain'}
                      </span>
                    </div>
                    {summary.paths.total > 0 && (
                      <StackedRow
                        code="PTH"
                        summary={`${summary.paths.linked}L · ${summary.paths.sparse}S · ${summary.paths.detached}D`}
                        segments={[
                          { id: 'l', pct: (summary.paths.linked / pt) * 100, color: '#34d399', label: 'Linked' },
                          { id: 's', pct: (summary.paths.sparse / pt) * 100, color: '#f99d1b', label: 'Sparse' },
                          { id: 'd', pct: (summary.paths.detached / pt) * 100, color: '#e53935', label: 'Detached' },
                        ]}
                      />
                    )}
                    {summary.edges.total > 0 && (
                      <StackedRow
                        code="EDG"
                        summary={`${summary.edges.seam}S · ${summary.edges.partial}P · ${summary.edges.barrier}B`}
                        segments={[
                          { id: 'sm', pct: (summary.edges.seam / et) * 100, color: '#5b8ab0', label: 'Seam' },
                          { id: 'pr', pct: (summary.edges.partial / et) * 100, color: '#c5a56e', label: 'Partial' },
                          { id: 'br', pct: (summary.edges.barrier / et) * 100, color: '#e53935', label: 'Barrier' },
                        ]}
                      />
                    )}
                    {summary.nodes.total > 0 && (
                      <StackedRow
                        code="NOD"
                        summary={`${summary.nodes.anchored}A · ${summary.nodes.memorable}M · ${summary.nodes.shapeless}Sh`}
                        segments={[
                          { id: 'a', pct: (summary.nodes.anchored / nt) * 100, color: '#34d399', label: 'Anchored' },
                          { id: 'm', pct: (summary.nodes.memorable / nt) * 100, color: '#f99d1b', label: 'Memorable' },
                          { id: 'sh', pct: (summary.nodes.shapeless / nt) * 100, color: '#e53935', label: 'Shapeless' },
                          { id: 'q', pct: (summary.nodes.quiet / nt) * 100, color: '#4c515c', label: 'Quiet' },
                        ]}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="bento-empty">Waiting for OpenStreetMap element reads…</p>
          )}
          <p className="bento-note">OSM feature proxies only — not residents’ mental maps.</p>
        </section>
        <section className="bento-tile" aria-label="Lynch classification key">
          <div className="bento-head">
            <span className="bento-k">SYMBOL KEY</span>
            <span className="bento-tag">LYNCH 1960</span>
          </div>
          <div className="bento-kv-list">
            <div className="bento-kv"><span className="bento-code">PTH</span><span>L linked · S sparse · D detached</span><span className="bento-muted">p.56</span></div>
            <div className="bento-kv"><span className="bento-code">EDG</span><span>S seam · P partial · B barrier</span><span className="bento-muted">p.63</span></div>
            <div className="bento-kv"><span className="bento-code">NOD</span><span>A anchored · M memorable · Sh shapeless</span><span className="bento-muted">p.72</span></div>
          </div>
        </section>
      </div>
    )
  }

  // ── Mode: Satellite (default) ─────────────────────────────────────────────
  const greenM2 = metrics.find((m) => m.id === 'green')
  const gdpPc = metrics.find((m) => m.id === 'gdp-pc')
  const aqiDef = metrics.find((m) => m.id === 'aqi')
  const xDef = metrics.find((m) => m.id === xMetric)
  const yDef = metrics.find((m) => m.id === yMetric)

  return (
    <div className="bento-rail" aria-label="Comparison diagrams">
      {summaryTile}
      <section className="bento-tile">
        <div className="bento-head">
          <span className="bento-k">KEY READINGS</span>
          <span className="bento-tag">{cities.length} CITIES</span>
        </div>
        <h3 className="bento-title">How visible cities compare now</h3>
        {greenM2 && (
          <MagnitudeBars
            title="Green / person"
            tag="UNSOURCED"
            benchmark={{ value: 9, label: 'WHO 9 m²/person benchmark (dashed line)' }}
            highlightedCityId={highlightedCityId}
            onHighlightCity={onHighlightCity}
            onExploreCity={onExploreCity}
            rows={cities.map((c, idx) => {
              const v = greenM2.value(c, liveByCity[c.id] ?? null)
              return { id: c.id, code: c.hudClockLabel, color: SERIES_COLORS[idx % SERIES_COLORS.length], value: v, text: v != null ? greenM2.format(v) : '—' }
            })}
          />
        )}
        {gdpPc && (
          <MagnitudeBars
            title="GDP / capita (output)"
            tag="REF"
            highlightedCityId={highlightedCityId}
            onHighlightCity={onHighlightCity}
            onExploreCity={onExploreCity}
            rows={cities.map((c, idx) => {
              const v = gdpPc.value(c, liveByCity[c.id] ?? null)
              return { id: c.id, code: c.hudClockLabel, color: SERIES_COLORS[idx % SERIES_COLORS.length], value: v, text: v != null ? gdpPc.format(v) : '—' }
            })}
          />
        )}
        {aqiDef && (
          <MagnitudeBars
            title="Current US AQI"
            tag="LIVE"
            benchmark={{ value: 50, label: 'US EPA Good / Moderate cut-off (AQI 50)' }}
            highlightedCityId={highlightedCityId}
            onHighlightCity={onHighlightCity}
            onExploreCity={onExploreCity}
            rows={cities.map((c, idx) => {
              const v = aqiDef.value(c, liveByCity[c.id] ?? null)
              return { id: c.id, code: c.hudClockLabel, color: SERIES_COLORS[idx % SERIES_COLORS.length], value: v, text: v != null ? aqiDef.format(v) : '—' }
            })}
          />
        )}
      </section>

      <CityRadar cities={cities} liveByCity={liveByCity} />

      <section className="bento-tile split-analysis-bar" aria-label="City metric relationship model">
        <span className="split-analysis-title">RELATIONSHIP</span>
        <label className="split-analysis-field">
          <span>X</span>
          <select value={xMetric} onChange={(e) => onChangeX(e.target.value)} aria-label="Correlation X metric">
            {metrics.map((metric) => <option key={metric.id} value={metric.id}>{metric.label}</option>)}
          </select>
        </label>
        <span className="split-analysis-vs">↔</span>
        <label className="split-analysis-field">
          <span>Y</span>
          <select value={yMetric} onChange={(e) => onChangeY(e.target.value)} aria-label="Correlation Y metric">
            {metrics.map((metric) => <option key={metric.id} value={metric.id}>{metric.label}</option>)}
          </select>
        </label>

        {correlationPoints.length >= 2 && xMetric !== yMetric && (
          <LabeledScatter
            points={correlationPoints.map((p) => ({
              id: p.city.id,
              code: p.city.hudClockLabel,
              name: p.city.name,
              color: colorFor(p.city.id),
              x: p.x,
              y: p.y,
            }))}
            xLabel={xDef?.shortLabel ?? xMetric}
            yLabel={yDef?.shortLabel ?? yMetric}
            ariaLabel="Selected city correlation scatter plot"
            formatX={(v) => xDef ? xDef.format(v) : fmtShort(v)}
            formatY={(v) => yDef ? yDef.format(v) : fmtShort(v)}
          />
        )}

        {correlation ? (
          <div className="split-analysis-result">
            <strong>r {correlation.r >= 0 ? '+' : ''}{correlation.r.toFixed(2)}</strong>
            <span>
              {relationshipLabel(correlation.r)} · n={correlation.n}
              {correlation.n >= 10 && ` · p≈${correlation.p < 0.001 ? '<0.001' : correlation.p.toFixed(3)}`}
            </span>
          </div>
        ) : (
          <div className="split-analysis-result split-analysis-result--empty">
            <strong>{correlationPoints.length}/4 comparable cities</strong>
            <span>{xMetric === yMetric ? 'Choose two different metrics' : 'Four cities with both values are required'}</span>
          </div>
        )}
        <span className="split-analysis-caveat">association only · reference profiles use mixed years · feeds show fetch age</span>
      </section>
    </div>
  )
}
