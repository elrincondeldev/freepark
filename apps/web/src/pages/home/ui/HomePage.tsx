import { AppHeader } from '@/widgets/app-header'
import { StreetList } from '@/widgets/street-list'

export function HomePage() {
  return (
    <div className="min-h-screen">
      <AppHeader />
      <StreetList />
    </div>
  )
}
