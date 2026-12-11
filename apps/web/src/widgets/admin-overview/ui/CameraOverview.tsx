import { useEffect, useState } from 'react'
import { cameraAdminApi, notMatchedRecently, type AdminCamera } from '@/entities/camera'
import { adminErrorMessage } from '@/features/admin-session'
import { paths } from '@/shared/config'
import { formatAgo, Link, useNow } from '@/shared/lib'
import { StatusPill } from './StatusPill'

/** Every monitored camera with its status, configuration counts and pending candidates. */
export function CameraOverview({ refreshKey = 0 }: { refreshKey?: number }) {
  const [cameras, setCameras] = useState<AdminCamera[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const now = useNow(30_000)

  useEffect(() => {
    let cancelled = false
    cameraAdminApi
      .list()
      .then((list) => !cancelled && setCameras(list))
      .catch((err) => !cancelled && setError(adminErrorMessage(err)))
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  if (error)
    return (
      <p role="alert" className="text-sm text-busy">
        {error}
      </p>
    )
  if (!cameras) return <p className="text-sm text-muted">Loading cameras…</p>

  const sorted = [...cameras].sort(
    (a, b) => b.candidates - a.candidates || a.name.localeCompare(b.name, 'es'),
  )
  return (
    <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
      {sorted.map((c) => (
        <li key={c.id} data-testid="admin-camera" data-camera={c.id}>
          <Link
            to={paths.adminCamera(c.id)}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 transition hover:bg-surface-2"
          >
            <span className="font-mono text-xs text-muted">{c.id}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
            <StatusPill camera={c} />
            {notMatchedRecently(c, now) && (
              <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-medium text-warn">
                Not matched recently
              </span>
            )}
            <span className="w-full text-xs text-muted sm:w-auto">
              {c.views} viewpoint{c.views === 1 ? '' : 's'} · {c.zones} zone
              {c.zones === 1 ? '' : 's'}
              {c.candidates > 0 && (
                <span className="font-medium text-accent">
                  {' '}
                  · {c.candidates} pending candidate{c.candidates === 1 ? '' : 's'}
                </span>
              )}
              {c.lastCapturedAt && <> · image {formatAgo(now - Date.parse(c.lastCapturedAt))}</>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
