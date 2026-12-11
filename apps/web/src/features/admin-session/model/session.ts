import { useSyncExternalStore } from 'react'
import { ApiError, getAdminToken, onAdminTokenChange, request, setAdminToken } from '@/shared/api'

export function useAdminToken(): string | null {
  return useSyncExternalStore(onAdminTokenChange, getAdminToken)
}

/** User-facing message for an admin API failure. */
export function adminErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'That token is not valid.'
    if (error.status === 429) return 'Too many attempts. Wait a few minutes and try again.'
    if (error.status === 404 && /admin/i.test(error.message))
      return 'The admin area is turned off on this server.'
    return error.message || `Request failed (${error.status}).`
  }
  return 'Could not reach the server.'
}

/** Checks the token against the server and keeps it for this tab only when it works. */
export async function signIn(token: string): Promise<string | null> {
  try {
    await request<{ ok: boolean }>('/api/admin/session', {
      headers: { Authorization: `Bearer ${token}` },
    })
    setAdminToken(token)
    return null
  } catch (error) {
    if (error instanceof ApiError && error.status === 404)
      return 'The admin area is turned off on this server.'
    return adminErrorMessage(error)
  }
}

export const signOut = () => setAdminToken(null)
