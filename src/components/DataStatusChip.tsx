/**
 * DataStatusChip — compact inline indicator for the topbar.
 * Kept in its own file so DataSourceStatus can stay cleanly lazy-loaded.
 */
import { useEffect, useState } from 'react'
import {
  CORE_SOURCE_IDS,
  SOURCE_REGISTRY,
  runSourceCheck,
  type SourceStatus,
} from '../data/source-registry'

export function DataStatusChip({ onClick }: { onClick: () => void }) {
  const [status, setStatus] = useState<SourceStatus>('checking')

  useEffect(() => {
    const check = async () => {
      const coreSources = SOURCE_REGISTRY.filter((source) =>
        CORE_SOURCE_IDS.includes(source.id as typeof CORE_SOURCE_IDS[number]),
      )
      const results = await Promise.allSettled(coreSources.map((source) => runSourceCheck(source)))
      if (results.some((r) => r.status === 'rejected' || r.value.status === 'offline')) {
        setStatus('offline')
      } else if (results.some((r) => r.status === 'fulfilled' && r.value.status === 'stale')) {
        setStatus('stale')
      } else {
        setStatus('live')
      }
    }
    check()
    const t = setInterval(check, 5 * 60_000)
    return () => clearInterval(t)
  }, [])

  const color = status === 'offline' ? '#ef4444' : status === 'live' ? 'var(--emerald)' : 'var(--amber)'

  return (
    <button
      className="data-chip"
      onClick={onClick}
      title={`Data source health: ${status}`}
      aria-label={`Data source status: ${status}`}
    >
      <span className="data-chip-dot" style={{ background: color }} />
      <span className="data-chip-label">Sources</span>
    </button>
  )
}
