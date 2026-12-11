import { cameraStatus, type AdminCamera } from '@/entities/camera'
import { cn } from '@/shared/ui'

const TONES = {
  free: 'bg-free/15 text-free',
  warn: 'bg-warn/15 text-warn',
  busy: 'bg-busy/15 text-busy',
  muted: 'bg-surface-2 text-muted',
}

export function StatusPill({ camera }: { camera: Pick<AdminCamera, 'online' | 'status'> }) {
  const { label, tone } = cameraStatus(camera)
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', TONES[tone])}>
      {label}
    </span>
  )
}
