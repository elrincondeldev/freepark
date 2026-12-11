import { motion } from 'framer-motion'
import { formatAge, isFree, type StreetSummary } from '@/entities/street'
import { FollowButton } from '@/features/follow-street'
import { paths } from '@/shared/config'
import { distanceKm, formatDistance, Link, type Coords } from '@/shared/lib'
import { AnimatedCount, cn } from '@/shared/ui'

export function StreetRow({
  street,
  now,
  near,
}: {
  street: StreetSummary
  now: number
  near: Coords | null
}) {
  const free = isFree(street)
  const stale = street.status === 'stale'
  const age = formatAge(street.updatedAt, now)
  const distance =
    near && street.lat !== null && street.lon !== null
      ? formatDistance(distanceKm(near, { lat: street.lat, lon: street.lon }))
      : null
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      data-testid="street-row"
      data-street={street.id}
      className="relative"
    >
      <Link
        to={paths.street(street.id)}
        className={cn(
          'flex min-h-16 items-center gap-3 rounded-2xl border py-3 pl-4 pr-14 transition',
          free
            ? 'border-free/30 bg-surface hover:border-free/60'
            : 'border-line/70 bg-surface/50 text-muted hover:bg-surface',
        )}
      >
        <span
          className={cn(
            'grid h-11 min-w-11 shrink-0 place-items-center rounded-xl px-2 text-lg font-semibold tabular-nums',
            free ? 'bg-free text-white' : 'bg-surface-2 text-muted',
          )}
          aria-label={
            stale || street.status === 'no_data'
              ? 'No current count'
              : `${street.freeSpaces} free space${street.freeSpaces === 1 ? '' : 's'}`
          }
        >
          {stale || street.status === 'no_data' ? '—' : <AnimatedCount value={street.freeSpaces} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate font-medium', free && 'text-ink')}>
            {street.name}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
            {stale && (
              <span className="rounded-full bg-warn/15 px-1.5 py-px font-medium text-warn">
                Outdated
              </span>
            )}
            {street.status === 'no_data' ? <span>No data yet</span> : age && <span>{age}</span>}
            {distance && <span>· {distance}</span>}
          </span>
        </span>
      </Link>
      <FollowButton street={street} className="absolute right-3 top-1/2 -translate-y-1/2" />
    </motion.li>
  )
}
