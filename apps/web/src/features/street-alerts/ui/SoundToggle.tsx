import { useFollowedStore } from '@/entities/street'
import { IconButton, MuteIcon, VolumeIcon } from '@/shared/ui'

export function SoundToggle() {
  const sound = useFollowedStore((s) => s.sound)
  const setSound = useFollowedStore((s) => s.setSound)
  return (
    <IconButton
      size="md"
      label={sound ? 'Mute alert sound' : 'Play a sound with alerts'}
      title={sound ? 'Alert sound on' : 'Alert sound off'}
      aria-pressed={sound}
      onClick={() => setSound(!sound)}
    >
      {sound ? <VolumeIcon /> : <MuteIcon />}
    </IconButton>
  )
}
