import { AnimatePresence, motion } from 'framer-motion'
import { svgPoints } from '@/shared/lib'
import { motionPresets } from '@/shared/ui'
import type { OverlayZone } from '../model/types'

/**
 * Parking overlay in normalised coordinates (viewBox 0 0 1 1) stacked on the image.
 * Green: available curb stretches. Red: stretches taken by parked cars. The overlay
 * cross-fades as a whole when a new image's result arrives; shapes do not animate.
 */
export function ParkingOverlay({
  frameKey,
  zones,
  faded = false,
}: {
  /** identifies the analysed image; a new key cross-fades the overlay */
  frameKey: string
  zones: OverlayZone[] | undefined
  faded?: boolean
}) {
  return (
    <AnimatePresence initial={false}>
      {zones && (
        <motion.svg
          key={frameKey}
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
          initial={{ opacity: 0 }}
          animate={{ opacity: faded ? 0.35 : 1 }}
          exit={{ opacity: 0 }}
          transition={motionPresets.slow}
          data-testid="overlay"
          data-frame={frameKey}
          aria-hidden
        >
          {zones.flatMap((z) => [
            ...z.occupied.map((o, i) => (
              <polygon
                key={`o-${z.zoneId}-${i}`}
                points={svgPoints(o.polygon)}
                className="fill-busy/30 stroke-busy"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                data-kind="occupied"
              />
            )),
            ...z.available.map((a, i) => (
              <polygon
                key={`a-${z.zoneId}-${i}`}
                points={svgPoints(a.polygon)}
                className="fill-free/40 stroke-free"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
                data-kind="available"
              />
            )),
          ])}
        </motion.svg>
      )}
    </AnimatePresence>
  )
}
