import { useCallback, useEffect, useState } from 'react'
import { cameraAdminApi, cameraStatus, type AdminCamera, type ProbeResult } from '@/entities/camera'
import { viewApi, type View } from '@/entities/view'
import { adminErrorMessage } from '@/features/admin-session'
import { ZoneEditor } from '@/features/edit-zones'
import { ViewManager } from '@/features/manage-views'
import { CandidatesPanel } from '@/features/review-candidates'
import { paths } from '@/shared/config'
import { formatAgo, Link, useNow } from '@/shared/lib'
import { ArrowLeftIcon, Button, toast } from '@/shared/ui'

/** One camera: newest image, viewpoints, zones and unknown-viewpoint candidates. */
export function CameraWorkspace({ cameraId }: { cameraId: string }) {
  const [camera, setCamera] = useState<AdminCamera | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [probe, setProbe] = useState<ProbeResult | null>(null)
  const [editing, setEditing] = useState<View | null>(null)
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const now = useNow(30_000)

  const reload = useCallback(async () => {
    try {
      setCamera(await cameraAdminApi.get(cameraId))
      setError(null)
    } catch (err) {
      setError(adminErrorMessage(err))
    }
  }, [cameraId])

  useEffect(() => {
    void reload()
  }, [reload])

  const changed = useCallback(() => {
    setVersion((v) => v + 1)
    void reload()
  }, [reload])

  async function editZones(viewId: number) {
    try {
      const view = (await viewApi.list(cameraId)).find((v) => v.id === viewId)
      if (view) setEditing(view)
    } catch (err) {
      setError(adminErrorMessage(err))
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      toast({ title: 'Camera request failed', body: adminErrorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  if (error && !camera)
    return (
      <p role="alert" className="text-sm text-busy">
        {error}
      </p>
    )
  if (!camera) return <p className="text-sm text-muted">Loading camera…</p>

  const imageUrl = probe?.url ?? camera.lastFrameUrl
  const frameId = probe?.frameId ?? camera.lastFrameId
  const capturedAt = probe?.capturedAt ?? camera.lastCapturedAt
  const status = cameraStatus(camera)

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link
          to={paths.admin}
          className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
        >
          <ArrowLeftIcon width={16} height={16} /> All cameras
        </Link>
        <h2 className="text-xl font-semibold">
          <span className="mr-2 font-mono text-sm text-muted">{camera.id}</span>
          {camera.name}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {status.label}
          {camera.reason && ` · ${camera.reason}`}
        </p>
      </div>

      <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="overflow-hidden rounded-2xl border border-line bg-surface-2">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={`Newest image of ${camera.name}`}
              className="aspect-video w-full object-cover"
            />
          ) : (
            <p className="grid aspect-video place-items-center text-sm text-muted">No image yet</p>
          )}
        </div>
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-muted">
            {capturedAt ? `Captured ${formatAgo(now - Date.parse(capturedAt))}` : 'Never captured'}
            {camera.lastMatchedAt &&
              ` · last matched ${formatAgo(now - Date.parse(camera.lastMatchedAt))}`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => run(async () => setProbe(await cameraAdminApi.probe(cameraId)))}
            >
              Fetch new image
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await cameraAdminApi.reanalyze(cameraId)
                  toast({ title: 'Re-analysis queued', body: 'The result appears in a moment.' })
                })
              }
            >
              Re-analyse now
            </Button>
          </div>
        </div>
      </section>

      {editing ? (
        <section>
          <div className="mb-3 flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              <ArrowLeftIcon width={14} height={14} /> Back to viewpoints
            </Button>
          </div>
          <ZoneEditor view={editing} onChanged={changed} />
        </section>
      ) : (
        <ViewManager
          key={version}
          cameraId={cameraId}
          frameId={frameId}
          currentViewId={camera.viewId}
          unknownView={camera.status === 'unknown_view'}
          onEditZones={editZones}
          onChanged={changed}
        />
      )}

      <CandidatesPanel
        cameraId={cameraId}
        onChanged={(viewId) => {
          changed()
          if (viewId !== undefined) void editZones(viewId)
        }}
      />
    </div>
  )
}
