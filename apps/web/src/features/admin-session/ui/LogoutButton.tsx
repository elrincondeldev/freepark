import { Button } from '@/shared/ui'
import { signOut } from '../model/session'

export function LogoutButton() {
  return (
    <Button variant="secondary" size="sm" onClick={signOut}>
      Sign out
    </Button>
  )
}
