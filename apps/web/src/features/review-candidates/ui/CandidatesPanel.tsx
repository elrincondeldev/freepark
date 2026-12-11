import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '@/shared/api'
import { formatAgo, useNow } from '@/shared/lib'
import { Button, rise, toast } from '@/shared/ui'
import { candidateApi, type Candidate } from '../api/candidateApi'

/**
 * Unknown directions the camera keeps showing. Promote one to a viewpoint (then draw its
 * zones), mark it ignored (never analysed), or delete it.
 */
export function CandidatesPanel({
  cameraId,
  onChanged,
}: {
  cameraId: string
  /** a viewpoint was created from a candidate */
  onChanged?: (viewId?: number) => void
}) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const now = useNow(30_000)

  const reload = useCallback(async () => {
    try {
      setCandidates(await candidateApi.list(cameraId))
    } catch {
      setError('Could not load candidates.')
    }
  }, [cameraId])

  useEffect(() => {
    void reload()
  }, [reload])

  async function act(id: number, action: () => Promise<{ id: number; name: string } | void>) {
    setBusy(id)
    setError(null)
    try {
      const view = await action()
      await reload()
      if (view) {
        onChanged?.(view.id)
        toast({ title: `Viewpoint “${view.name}” created` })
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label="Unknown viewpoints">
      <h3 className="font-semibold">Unknown viewpoints</h3>
      <p className="text-sm text-muted">
        Directions this camera showed repeatedly that match no saved viewpoint.
      </p>
      {error && (
        <p role="alert" className="text-sm text-busy">
          {error}
        </p>
      )}
      {candidates?.length === 0 && <p className="text-sm text-muted">Nothing to review.</p>}
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <AnimatePresence>
          {candidates?.map((c) => (
            <CandidateCard
              key={c.id}
              candidate={c}
              now={now}
              busy={busy === c.id}
              onPromote={(name) => act(c.id, () => candidateApi.promote(c.id, name))}
              onIgnore={() =>
                act(c.id, async () => {
                  await candidateApi.ignore(c.id)
                  onChanged?.()
                })
              }
              onDelete={() => act(c.id, () => candidateApi.remove(c.id))}
            />
          ))}
        </AnimatePresence>
      </ul>
    </section>
  )
}

function CandidateCard({
  candidate,
  now,
  busy,
  onPromote,
  onIgnore,
  onDelete,
}: {
  candidate: Candidate
  now: number
  busy: boolean
  onPromote: (name: string) => void
  onIgnore: () => void
  onDelete: () => void
}) {
  const [name, setName] = useState('')
  return (
    <motion.li
      layout="position"
      {...rise}
      data-testid="candidate"
      className="overflow-hidden rounded-xl border border-line bg-surface"
    >
      <img
        src={candidate.imageUrl}
        alt={`Unknown viewpoint ${candidate.id}`}
        className="aspect-video w-full bg-surface-2 object-cover"
      />
      <div className="flex flex-col gap-2 p-3">
        <p className="text-xs text-muted">
          Seen {candidate.sightings} time{candidate.sightings === 1 ? '' : 's'} · last{' '}
          {formatAgo(now - Date.parse(candidate.lastSeen))}
        </p>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) onPromote(name.trim())
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Viewpoint name"
            aria-label={`Name for viewpoint ${candidate.id}`}
            maxLength={80}
            className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-sm"
          />
          <Button type="submit" size="xs" disabled={busy || !name.trim()}>
            Save as viewpoint
          </Button>
        </form>
        <div className="flex gap-1.5">
          <Button
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={onIgnore}
            title="Recognise this direction but never analyse it"
          >
            Ignore
          </Button>
          <Button
            size="xs"
            variant="ghost"
            className="text-busy hover:text-busy"
            disabled={busy}
            onClick={onDelete}
          >
            Delete
          </Button>
        </div>
      </div>
    </motion.li>
  )
}
