import { useEffect, useState } from 'react'
import { formatAge, streetApi, useStreetStore, type StreetDetail } from '@/entities/street'
import { FollowButton } from '@/features/follow-street'
import { ApiError } from '@/shared/api'
import { paths } from '@/shared/config'
import { Link, useNow } from '@/shared/lib'
import { AnimatedCount, ArrowLeftIcon, cn } from '@/shared/ui'
import { AppHeader } from '@/widgets/app-header'
import { StreetCameras } from '@/widgets/street-cameras'

type Load =
  | { state: 'loading' }
  | { state: 'notFound' }
  | { state: 'error' }
  | { state: 'ok'; detail: StreetDetail }

export function StreetPage({ id }: { id: string }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  // The live summary changes whenever the server publishes a new result for this street.
  const live = useStreetStore((s) => s.streets?.[id])
  const version = live ? `${live.updatedAt}|${live.freeSpaces}|${live.status}` : null
  const now = useNow(15_000)

  useEffect(() => {
    let cancelled = false
    streetApi
      .get(id)
      .then((detail) => !cancelled && setLoad({ state: 'ok', detail }))
      .catch((err) => {
        if (cancelled) return
        setLoad((prev) =>
          err instanceof ApiError && err.status === 404
            ? { state: 'notFound' }
            : prev.state === 'ok'
              ? prev // keep showing the last result on a transient error
              : { state: 'error' },
        )
      })
    return () => {
      cancelled = true
    }
  }, [id, version])

  const street = live ?? (load.state === 'ok' ? load.detail.street : null)

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-5">
        <Link
          to={paths.home}
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted transition hover:text-ink"
        >
          <ArrowLeftIcon width={16} height={16} /> All streets
        </Link>

        {load.state === 'notFound' ? (
          <div className="py-16 text-center">
            <h1 className="text-xl font-semibold">Street not found</h1>
            <p className="mt-2 text-sm text-muted">It may no longer be analysed.</p>
            <Link
              to={paths.home}
              className="mt-6 inline-block font-medium text-free hover:underline"
            >
              Back to all streets
            </Link>
          </div>
        ) : load.state === 'error' ? (
          <p role="alert" className="py-16 text-center text-muted">
            This street could not be loaded. Check your connection and try again.
          </p>
        ) : !street || load.state === 'loading' ? (
          <p role="status" className="py-16 text-center text-muted">
            Loading…
          </p>
        ) : (
          <>
            <div className="mb-6 flex items-start gap-3">
              <div className="mr-auto min-w-0">
                <h1 className="text-2xl font-semibold tracking-tight">{street.name}</h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted">
                  {street.status === 'stale' || street.status === 'no_data' ? (
                    <span className="rounded-full bg-warn/15 px-2 py-px text-xs font-medium text-warn">
                      {street.status === 'stale' ? 'Outdated' : 'No data yet'}
                    </span>
                  ) : (
                    <span
                      className={cn(
                        'font-semibold',
                        street.freeSpaces > 0 ? 'text-free' : 'text-ink',
                      )}
                    >
                      <AnimatedCount value={street.freeSpaces} /> free space
                      {street.freeSpaces === 1 ? '' : 's'}
                    </span>
                  )}
                  {formatAge(street.updatedAt, now) && (
                    <span>· {formatAge(street.updatedAt, now)}</span>
                  )}
                </p>
              </div>
              <FollowButton street={street} size="md" />
            </div>
            <StreetCameras entries={load.detail.entries} />
          </>
        )}
      </main>
    </div>
  )
}
