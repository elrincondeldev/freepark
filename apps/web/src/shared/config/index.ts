/** Vigo camera frames are 384×216; geometry that needs isotropic pixels uses this space. */
export const FRAME_WIDTH = 384
export const FRAME_HEIGHT = 216

/** Typical update cadence of the Vigo camera source. */
export const SOURCE_INTERVAL_MS = 70_000

/** Public street list. */
export const APP_PATH = '/app'
export const ADMIN_PATH = '/admin'
export const isAppPath = (pathname: string) =>
  pathname === APP_PATH || pathname.startsWith(`${APP_PATH}/`)

export const paths = {
  landing: '/',
  home: APP_PATH,
  street: (id: string) => `${APP_PATH}/streets/${encodeURIComponent(id)}`,
  admin: ADMIN_PATH,
  adminCamera: (id: string) => `${ADMIN_PATH}/cameras/${encodeURIComponent(id)}`,
}

/** Public address of the hosted app. */
export const SITE_URL = 'https://getfreepark.com'

export const GITHUB_REPO = 'elrincondeldev/freepark'
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`
