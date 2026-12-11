import { useFollowedStore } from '@/entities/street'
import { BellIcon, BellOffIcon, cn } from '@/shared/ui'
import { followStreet } from '../model/followStreet'

export function FollowButton({
  street,
  size = 'sm',
  className,
}: {
  street: { id: string; name: string }
  size?: 'sm' | 'md'
  className?: string
}) {
  const following = useFollowedStore((s) => s.ids.includes(street.id))
  return (
    <button
      type="button"
      aria-pressed={following}
      aria-label={following ? `Stop following ${street.name}` : `Follow ${street.name}`}
      title={following ? 'Following: you get alerts' : 'Get an alert when it has space'}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void followStreet(street.id, street.name)
      }}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full font-medium transition',
        size === 'sm' ? 'h-9 w-9' : 'h-10 px-4 text-sm',
        following
          ? 'bg-free/15 text-free hover:bg-free/25'
          : 'text-muted hover:bg-surface-2 hover:text-ink',
        className,
      )}
    >
      {following ? <BellIcon width={18} height={18} /> : <BellOffIcon width={18} height={18} />}
      {size === 'md' && (following ? 'Following' : 'Follow')}
    </button>
  )
}
