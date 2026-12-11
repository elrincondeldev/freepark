import { useEffect, useState } from 'react'
import { cameraAdminApi, type Usage } from '@/entities/camera'
import { cn } from '@/shared/ui'

/** Detections used against the hourly budget. */
export function UsagePanel() {
  const [usage, setUsage] = useState<Usage | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    cameraAdminApi
      .usage()
      .then((u) => !cancelled && setUsage(u))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [])

  if (failed) return <p className="text-sm text-muted">Usage is not available.</p>
  if (!usage) return null
  const exhausted = usage.budgetPerHour > 0 && usage.lastHour >= usage.budgetPerHour
  const ratio = usage.budgetPerHour > 0 ? Math.min(1, usage.lastHour / usage.budgetPerHour) : 0
  const top = [...usage.perCamera].sort((a, b) => b.count - a.count).slice(0, 5)
  return (
    <section aria-label="Detection usage" className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-baseline gap-2">
        <h3 className="font-semibold">Detections</h3>
        {exhausted && (
          <span className="rounded-full bg-busy/15 px-2 py-0.5 text-[11px] font-medium text-busy">
            Budget exhausted
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">
        <span className="font-semibold text-ink tabular-nums">{usage.lastHour}</span> of{' '}
        {usage.budgetPerHour} this hour · {usage.last24h} in the last 24 h
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
        <div
          className={cn('h-full rounded-full', exhausted ? 'bg-busy' : 'bg-free')}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
      {top.length > 0 && (
        <p className="mt-3 text-xs text-muted">
          Most used: {top.map((c) => `${c.cameraId} (${c.count})`).join(', ')}
        </p>
      )}
    </section>
  )
}
