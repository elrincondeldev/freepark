import { motion } from 'framer-motion'
import { FreeSpacesChip, ParkingOverlay } from '@/entities/feed'
import { formatAge, type StreetEntry } from '@/entities/street'
import { useNow } from '@/shared/lib'
import { rise } from '@/shared/ui'

export function StreetCameras({ entries }: { entries: StreetEntry[] }) {
  const now = useNow(15_000)
  if (entries.length === 0)
    return (
      <p className="rounded-xl bg-surface px-4 py-6 text-center text-sm text-muted">
        No camera has a current image of this street.
      </p>
    )
  return (
    <ul className="flex flex-col gap-6">
      {entries.map((entry) => {
        const stale = entry.freshness === 'stale'
        return (
          <motion.li
            key={`${entry.cameraId}-${entry.viewId}`}
            {...rise}
            data-testid="street-entry"
            className="overflow-hidden rounded-2xl border border-line bg-surface"
          >
            <div className="relative aspect-video bg-surface-2">
              <img
                src={entry.frameUrl}
                alt={`${entry.cameraName}, ${entry.viewName}`}
                className="h-full w-full object-cover"
              />
              <ParkingOverlay frameKey={entry.frameId} zones={entry.zones} faded={stale} />
              <div className="absolute right-2 top-2">
                <FreeSpacesChip total={stale ? null : entry.freeSpaces} />
              </div>
              {stale && (
                <span className="absolute left-2 top-2 rounded-full bg-warn px-2 py-0.5 text-[11px] font-semibold text-black">
                  Outdated
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="font-medium">{entry.cameraName}</span>
              <span className="text-muted">{entry.viewName}</span>
              <span className="ml-auto text-xs text-muted">
                Captured {formatAge(entry.capturedAt, now) ?? 'at an unknown time'}
              </span>
            </div>
            {entry.zones.length > 0 && (
              <ul className="flex flex-wrap gap-2 px-4 pb-4 text-xs text-muted">
                {entry.zones.map((z) => (
                  <li key={z.zoneId} className="rounded-full bg-surface-2 px-2.5 py-1">
                    {z.name}: {z.spaces} free
                  </li>
                ))}
              </ul>
            )}
          </motion.li>
        )
      })}
    </ul>
  )
}
