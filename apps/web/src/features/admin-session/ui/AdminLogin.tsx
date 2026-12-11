import { useState } from 'react'
import { Button, LogoMark, TextField } from '@/shared/ui'
import { signIn } from '../model/session'

export function AdminLogin() {
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="mx-auto mt-[14vh] flex max-w-sm flex-col gap-4 rounded-3xl border border-line bg-surface p-6 shadow-xl shadow-black/5"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!token.trim()) return setError('Enter the admin token.')
        setBusy(true)
        setError(null)
        const problem = await signIn(token.trim())
        setBusy(false)
        if (problem) setError(problem)
      }}
    >
      <div className="flex items-center gap-2.5">
        <LogoMark size={32} />
        <h1 className="text-lg font-semibold">FreePark admin</h1>
      </div>
      <p className="text-sm text-muted">
        Enter the <code className="font-mono text-xs">ADMIN_TOKEN</code> configured on the server.
        It is kept only in this tab.
      </p>
      <TextField
        label="Admin token"
        type="password"
        autoComplete="off"
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-sm text-busy">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? 'Checking…' : 'Sign in'}
      </Button>
    </form>
  )
}
