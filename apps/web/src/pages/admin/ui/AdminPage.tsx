import { useState } from 'react'
import { AdminLogin, LogoutButton, useAdminToken } from '@/features/admin-session'
import { ConfigTransfer } from '@/features/transfer-config'
import { paths } from '@/shared/config'
import { Link } from '@/shared/lib'
import { LogoMark } from '@/shared/ui'
import { CameraWorkspace } from '@/widgets/admin-camera'
import { CameraOverview, UsagePanel } from '@/widgets/admin-overview'

/** Admin area: token sign-in, camera overview and per-camera configuration. */
export function AdminPage({ cameraId }: { cameraId: string | null }) {
  const token = useAdminToken()
  const [refreshKey, setRefreshKey] = useState(0)
  if (!token)
    return (
      <div className="min-h-screen px-4">
        <AdminLogin />
      </div>
    )
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-bg/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link to={paths.admin} className="flex items-center gap-2.5">
            <LogoMark size={28} />
            <span className="font-semibold">FreePark admin</span>
          </Link>
          <div className="ml-auto">
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6">
        {cameraId ? (
          <CameraWorkspace key={cameraId} cameraId={cameraId} />
        ) : (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-start">
              <UsagePanel />
              <ConfigTransfer onImported={() => setRefreshKey((k) => k + 1)} />
            </div>
            <h2 className="text-lg font-semibold">Cameras</h2>
            <CameraOverview refreshKey={refreshKey} />
          </div>
        )}
      </main>
    </div>
  )
}
