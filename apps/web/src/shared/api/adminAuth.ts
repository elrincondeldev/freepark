import { request } from './http'

/** The admin token lives only for this browser tab (sessionStorage), never in localStorage. */
const TOKEN_KEY = 'freepark:admin-token'
type Listener = (token: string | null) => void
const listeners = new Set<Listener>()

function session(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}

/** Fallback when sessionStorage is blocked: the token then lives until the page closes. */
let memoryToken: string | null = null

export function getAdminToken(): string | null {
  try {
    const s = session()
    if (s) return s.getItem(TOKEN_KEY)
  } catch {
    /* blocked */
  }
  return memoryToken
}

export function setAdminToken(token: string | null): void {
  memoryToken = null
  try {
    const s = session()
    if (!s) throw new Error('unavailable')
    if (token) s.setItem(TOKEN_KEY, token)
    else s.removeItem(TOKEN_KEY)
  } catch {
    memoryToken = token
  }
  listeners.forEach((l) => l(token))
}

export function onAdminTokenChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Admin API call with the bearer token; a 401 signs the tab out. */
export async function adminRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAdminToken()
  try {
    return await request<T>(path, {
      ...init,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init?.headers },
    })
  } catch (error) {
    if ((error as { status?: number }).status === 401) setAdminToken(null)
    throw error
  }
}
