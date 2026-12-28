/**
 * District Compare Panel — side-by-side comparison of two Bangkok districts.
 *
 * Activated when two districts are selected. Shows:
 *   - Recent citizen reports in each
 */
import { useMemo } from 'react'
import { useSelectionStore } from '../store/selectionStore'
import { useDistrictData } from '../hooks/useDistrictData'

export function DistrictComparePanel() {
  const districtComparePair = useSelectionStore((s) => s.districtComparePair)
  const { districts } = useDistrictData()

  const [d1, d2] = useMemo(() => {
    if (!districtComparePair) return [null, null]
    const a = districts.find((d) => d.name_th === districtComparePair[0]) ?? null
    const b = districts.find((d) => d.name_th === districtComparePair[1]) ?? null
    return [a, b]
  }, [districtComparePair, districts])

  if (!d1 || !d2) {
    return (
      <div className="district-compare-panel district-compare-panel--empty">
        <div className="district-compare-hint">
          Select 2 districts to compare
        </div>
        <div className="district-compare-subhint">
          Shift-click a second district in the leaderboard
        </div>
      </div>
    )
  }

  return (
    <div className="district-compare-panel">
      <div className="district-compare-header">
        <span className="district-compare-title">DISTRICT COMPARE</span>
        <button
          className="district-compare-close"
          onClick={() => useSelectionStore.getState().setDistrictComparePair(null)}
        >
          ✕
        </button>
      </div>

      <div className="district-compare-names">
        <div className="district-compare-side">
          <span className="district-compare-dot" style={{ color: '#f59e0b' }}>●</span>
          <span className="district-compare-name">{d1.name_en.replace(/([A-Z])/g, ' $1').trim()}</span>
        </div>
        <span className="district-compare-vs">VS</span>
        <div className="district-compare-side">
          <span className="district-compare-dot" style={{ color: '#58a6ff' }}>●</span>
          <span className="district-compare-name">{d2.name_en.replace(/([A-Z])/g, ' $1').trim()}</span>
        </div>
      </div>

      <div className="district-compare-metrics">
        <div className="district-compare-metric">
          <span className="district-compare-metric-label">Complaints</span>
          <div className="district-compare-bars">
            <div className="district-compare-bar-wrap">
              <div className="district-compare-bar" style={{ width: `${Math.min(100, (d1.complaint_count / Math.max(d1.complaint_count, d2.complaint_count)) * 100)}%`, background: '#f59e0b' }} />
              <span>{d1.complaint_count}</span>
            </div>
            <div className="district-compare-bar-wrap">
              <div className="district-compare-bar" style={{ width: `${Math.min(100, (d2.complaint_count / Math.max(d1.complaint_count, d2.complaint_count)) * 100)}%`, background: '#58a6ff' }} />
              <span>{d2.complaint_count}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
