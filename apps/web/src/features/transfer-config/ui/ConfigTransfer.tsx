import { useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { Button, toast } from '@/shared/ui'
import { configApi } from '../api/configApi'

const EXPORT_FILE = 'freepark-config.json'

function readText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })
}

/** Download the server configuration, or import one (also accepts browser-version exports). */
export function ConfigTransfer({ onImported }: { onImported?: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function download() {
    setError(null)
    try {
      const snapshot = await configApi.export()
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }),
      )
      const a = document.createElement('a')
      a.href = url
      a.download = EXPORT_FILE
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Export failed.')
    }
  }

  async function upload(file: File) {
    setBusy(true)
    setError(null)
    try {
      const text = await readText(file)
      let snapshot: unknown
      try {
        snapshot = JSON.parse(text)
      } catch {
        throw new Error('That file is not valid JSON.')
      }
      const result = await configApi.import(snapshot)
      toast({
        title: 'Configuration imported',
        body: `${result.views} viewpoints and ${result.zones} zones.`,
      })
      onImported?.()
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `Import rejected: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Import failed.',
      )
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <section className="flex flex-col gap-2" aria-label="Configuration">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={download}>
          Export configuration
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? 'Importing…' : 'Import configuration'}
        </Button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          aria-label="Configuration file"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void upload(file)
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-busy">
          {error}
        </p>
      )}
    </section>
  )
}
