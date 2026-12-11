import { AnimatePresence, motion } from 'framer-motion'
import type { ReactNode } from 'react'
import { useStreetStore } from '@/entities/street'
import { SoundToggle } from '@/features/street-alerts'
import { paths } from '@/shared/config'
import { Link, type ConnectionState } from '@/shared/lib'
import { LogoMark, Wordmark } from '@/shared/ui'

export function AppHeader({ children }: { children?: ReactNode }) {
  const connection = useStreetStore((s) => s.connection)
  return (
    <header className="sticky top-0 z-20 border-b border-line/70 bg-bg/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
        <Link
          to={paths.home}
          className="flex items-center gap-2.5 rounded-xl"
          aria-label="FreePark streets"
        >
          <LogoMark size={32} className="drop-shadow-sm" />
          <Wordmark className="font-semibold tracking-tight" />
        </Link>
        <ConnectionPill state={connection} />
        <div className="ml-auto flex items-center gap-2">
          {children}
          <SoundToggle />
        </div>
      </div>
    </header>
  )
}

export function ConnectionPill({ state }: { state: ConnectionState }) {
  return (
    <AnimatePresence mode="wait">
      {state !== 'open' && (
        <motion.span
          key={state}
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0 }}
          className="flex items-center gap-1.5 rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-medium text-warn"
          role="status"
        >
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
          {state === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
        </motion.span>
      )}
    </AnimatePresence>
  )
}
