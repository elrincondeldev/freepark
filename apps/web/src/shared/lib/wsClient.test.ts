import { WsClient } from './wsClient'

class MockSocket {
  static OPEN = 1
  static instances: MockSocket[] = []
  readyState = 0
  sent: string[] = []
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  constructor(public url: string) {
    MockSocket.instances.push(this)
  }
  send(data: string) {
    this.sent.push(data)
  }
  close() {
    this.readyState = 3
    this.onclose?.()
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
}

beforeEach(() => {
  MockSocket.instances = []
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

function client(onMessage = vi.fn(), onState = vi.fn()) {
  const c = new WsClient<unknown>({
    url: 'ws://test/ws',
    onMessage,
    onState,
    WebSocketImpl: MockSocket as unknown as typeof WebSocket,
    random: () => 0.5,
  })
  return { c, onMessage, onState }
}

test('sends nothing on open: the server pushes the snapshot by itself', () => {
  const { c, onState } = client()
  c.connect()
  const ws = MockSocket.instances[0]
  expect(ws.url).toBe('ws://test/ws')
  ws.open()
  expect(ws.sent).toEqual([])
  expect(onState).toHaveBeenLastCalledWith('open')
})

test('reconnects with backoff after the connection drops', () => {
  const { c, onState } = client()
  c.connect()
  MockSocket.instances[0].open()
  MockSocket.instances[0].close() // connection drops
  expect(onState).toHaveBeenLastCalledWith('reconnecting')
  vi.advanceTimersByTime(999)
  expect(MockSocket.instances).toHaveLength(1)
  vi.advanceTimersByTime(1)
  expect(MockSocket.instances).toHaveLength(2)
  MockSocket.instances[1].open()
  expect(MockSocket.instances[1].sent).toEqual([])
  expect(onState).toHaveBeenLastCalledWith('open')
})

test('backoff grows and is capped', () => {
  const { c } = client()
  const delays = []
  for (let i = 0; i < 7; i++) {
    delays.push(c.nextDelay())
    ;(c as unknown as { attempts: number }).attempts += 1
  }
  expect(delays).toEqual([1000, 2000, 4000, 8000, 15000, 15000, 15000])
})

test('parses messages, sends only when open and stops after close()', () => {
  const { c, onMessage } = client()
  c.connect()
  const ws = MockSocket.instances[0]
  expect(c.send({ type: 'ping' })).toBe(false)
  ws.open()
  expect(c.send({ type: 'ping' })).toBe(true)
  expect(ws.sent).toEqual(['{"type":"ping"}'])
  ws.onmessage?.({ data: JSON.stringify({ type: 'pong' }) })
  ws.onmessage?.({ data: 'not json' })
  expect(onMessage).toHaveBeenCalledTimes(1)
  c.close()
  vi.advanceTimersByTime(60_000)
  expect(MockSocket.instances).toHaveLength(1)
})
