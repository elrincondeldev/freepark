import {
  createElement,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type MouseEvent,
} from 'react'

export type Route =
  | { name: 'landing' }
  | { name: 'home' }
  | { name: 'street'; id: string }
  | { name: 'admin' }
  | { name: 'adminCamera'; id: string }

const NAV_EVENT = 'freepark:navigate'
// Same prefixes as APP_PATH / ADMIN_PATH in shared/config (segments may not import each other).
const APP_PATH = '/app'
const ADMIN_PATH = '/admin'

const decode = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Maps a pathname to a typed route; unknown paths under /app or /admin fall back to their root. */
export function resolveRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/'
  const street = path.match(new RegExp(`^${APP_PATH}/streets/([^/]+)$`))
  if (street) return { name: 'street', id: decode(street[1]) }
  if (path === APP_PATH || path.startsWith(`${APP_PATH}/`)) return { name: 'home' }
  const camera = path.match(new RegExp(`^${ADMIN_PATH}/cameras/([^/]+)$`))
  if (camera) return { name: 'adminCamera', id: decode(camera[1]) }
  if (path === ADMIN_PATH || path.startsWith(`${ADMIN_PATH}/`)) return { name: 'admin' }
  return { name: 'landing' }
}

export function navigate(to: string, { replace = false }: { replace?: boolean } = {}): void {
  if (replace) window.history.replaceState({}, '', to)
  else window.history.pushState({}, '', to)
  window.dispatchEvent(new Event(NAV_EVENT))
  window.scrollTo?.({ top: 0 })
}

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange)
  window.addEventListener(NAV_EVENT, onChange)
  return () => {
    window.removeEventListener('popstate', onChange)
    window.removeEventListener(NAV_EVENT, onChange)
  }
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname)
}

export function useRoute(): Route {
  return resolveRoute(usePathname())
}

/** In-app link: plain anchor (shareable, middle-click works) that navigates without reload. */
export function Link({
  to,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return createElement('a', {
    ...props,
    href: to,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(event)
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        props.target === '_blank'
      )
        return
      event.preventDefault()
      navigate(to)
    },
  })
}
