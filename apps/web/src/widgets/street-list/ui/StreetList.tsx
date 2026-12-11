import { AnimatePresence } from 'framer-motion'
import { useMemo, useState } from 'react'
import { useStreetStore } from '@/entities/street'
import { currentPosition, useNow, type Coords } from '@/shared/lib'
import { Button, LocateIcon } from '@/shared/ui'
import { groupStreets } from '../model/order'
import { StreetRow } from './StreetRow'

export function StreetList() {
  const streets = useStreetStore((s) => s.streets)
  const health = useStreetStore((s) => s.health)
  const now = useNow(15_000)
  const [near, setNear] = useState<Coords | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState<string | null>(null)

  const groups = useMemo(
    () => groupStreets(streets ? Object.values(streets) : [], near),
    [streets, near],
  )

  async function locate() {
    if (near) return setNear(null)
    setLocating(true)
    setLocationError(null)
    try {
      setNear(await currentPosition())
    } catch {
      setLocationError('Location is not available, so streets stay ordered by free spaces.')
    } finally {
      setLocating(false)
    }
  }

  return (
    <section className="mx-auto max-w-3xl px-4 pb-24 pt-6">
      {health && !health.worker.up && (
        <p role="status" className="mb-4 rounded-xl bg-warn/15 px-4 py-2.5 text-sm text-warn">
          Camera analysis is paused right now, so the data below may be outdated.
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-semibold tracking-tight">Free parking in Vigo</h1>
          <p className="text-sm text-muted">Live from the city's traffic cameras.</p>
        </div>
        {streets && Object.keys(streets).length > 0 && (
          <Button
            variant={near ? 'success' : 'secondary'}
            size="sm"
            onClick={locate}
            disabled={locating}
          >
            <LocateIcon width={15} height={15} />
            {near ? 'Nearest first' : locating ? 'Locating…' : 'Sort by distance'}
          </Button>
        )}
      </div>
      {locationError && <p className="mb-3 text-xs text-muted">{locationError}</p>}

      {streets === null ? (
        <p className="py-16 text-center text-muted" role="status">
          Loading streets…
        </p>
      ) : Object.keys(streets).length === 0 ? (
        <div className="py-16 text-center">
          <p className="font-medium">No streets are being analysed yet.</p>
          <p className="mt-1 text-sm text-muted">Check back soon: cameras are being set up.</p>
        </div>
      ) : (
        <>
          <h2 className="sr-only">Streets with free space</h2>
          {groups.free.length === 0 && (
            <p className="mb-4 rounded-xl bg-surface px-4 py-3 text-sm text-muted">
              No free spaces seen right now. Follow a street to hear when one opens.
            </p>
          )}
          <ul className="flex flex-col gap-2" aria-label="Streets with free space">
            <AnimatePresence initial={false}>
              {groups.free.map((s) => (
                <StreetRow key={s.id} street={s} now={now} near={near} />
              ))}
            </AnimatePresence>
          </ul>
          {groups.others.length > 0 && (
            <>
              <h2 className="mb-2 mt-8 text-xs font-medium uppercase tracking-wide text-muted">
                No space right now
              </h2>
              <ul className="flex flex-col gap-2" aria-label="Other streets">
                <AnimatePresence initial={false}>
                  {groups.others.map((s) => (
                    <StreetRow key={s.id} street={s} now={now} near={near} />
                  ))}
                </AnimatePresence>
              </ul>
            </>
          )}
        </>
      )}
    </section>
  )
}
