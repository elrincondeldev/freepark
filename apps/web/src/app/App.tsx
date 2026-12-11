import { MotionConfig } from 'framer-motion'
import { lazy, Suspense } from 'react'
import { HomePage } from '@/pages/home'
import { LandingPage } from '@/pages/landing'
import { StreetPage } from '@/pages/street'
import { useRoute } from '@/shared/lib'
import { Toaster } from '@/shared/ui'
import { AppRuntime } from './AppRuntime'

// The admin area ships in its own chunk; visitors never download it.
const AdminPage = lazy(() => import('@/pages/admin').then((m) => ({ default: m.AdminPage })))

export function App() {
  const route = useRoute()
  return (
    <MotionConfig reducedMotion="user">
      {route.name === 'landing' ? (
        <LandingPage />
      ) : route.name === 'admin' || route.name === 'adminCamera' ? (
        <Suspense fallback={<p className="p-8 text-center text-muted">Loading…</p>}>
          <AdminPage cameraId={route.name === 'adminCamera' ? route.id : null} />
        </Suspense>
      ) : (
        <>
          <AppRuntime />
          {route.name === 'street' ? <StreetPage key={route.id} id={route.id} /> : <HomePage />}
        </>
      )}
      <Toaster />
    </MotionConfig>
  )
}
