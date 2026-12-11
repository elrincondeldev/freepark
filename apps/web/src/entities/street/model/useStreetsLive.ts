import { useEffect } from 'react'
import { WsClient, defaultWsUrl } from '@/shared/lib'
import { streetApi } from '../api/streetApi'
import { useStreetStore } from './store'
import type { StreetMessage } from './types'

const PING_MS = 25_000

/**
 * Keeps the street store live: loads the list over REST, then follows /ws, whose first
 * message (and the first after every reconnect) is a full snapshot. Mount once.
 */
export function useStreetsLive(options: { url?: string; WebSocketImpl?: typeof WebSocket } = {}) {
  const { url, WebSocketImpl } = options
  useEffect(() => {
    const { apply, setConnection } = useStreetStore.getState()
    let cancelled = false
    streetApi
      .list()
      .then((snap) => {
        if (!cancelled && useStreetStore.getState().streets === null)
          apply({ type: 'streets', ...snap })
      })
      .catch(() => {})
    streetApi
      .health()
      .then((health) => !cancelled && apply({ type: 'health', health }))
      .catch(() => {})

    const client = new WsClient<StreetMessage>({
      url: url ?? defaultWsUrl('/ws'),
      onMessage: apply,
      onState: setConnection,
      ...(WebSocketImpl ? { WebSocketImpl } : {}),
    })
    client.connect()
    const ping = setInterval(() => {
      client.send({ type: 'ping' })
    }, PING_MS)
    return () => {
      cancelled = true
      clearInterval(ping)
      client.close()
    }
  }, [url, WebSocketImpl])
}
