import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import type { ApiContext, Health } from '../context.js'
import type { StreetSummary } from '../streets.js'

/**
 * Pushes street availability to every connected browser: a snapshot on connect, then `street`
 * diffs when results or configuration change (checked every second) or freshness moves (every 5 s).
 */
export class LiveHub {
  private sockets = new Set<WebSocket>()
  private sent = new Map<string, string>()
  private health = ''
  private marker = ''
  private timers: NodeJS.Timeout[] = []
  private busy = false
  constructor(private readonly ctx: ApiContext, private readonly options: { pollMs?: number; freshnessMs?: number } = {}) {}

  async add(socket: WebSocket): Promise<void> {
    this.sockets.add(socket); this.start()
    socket.on('close', () => { this.sockets.delete(socket); if (!this.sockets.size) this.stop() })
    socket.on('message', (raw: Buffer) => {
      const text = raw.toString()
      let ping = text === 'ping'
      if (!ping) try { ping = (JSON.parse(text) as { type?: unknown }).type === 'ping' } catch { /* ignore */ }
      if (ping) send(socket, { type: 'pong' })
    })
    const streets = (await this.ctx.streetIndex()).summaries(), health = this.ctx.health()
    if (!this.sent.size) this.remember(streets, health)
    send(socket, { type: 'streets', streets, health, generatedAt: new Date(this.ctx.now()).toISOString() })
  }
  /** Recomputes streets and sends what changed; `force` skips the cheap seq/config check. */
  async refresh(force = false): Promise<void> {
    if (this.busy || !this.sockets.size) return
    const marker = `${this.ctx.results.seq()}:${this.ctx.results.configVersion()}`
    if (!force && marker === this.marker) return
    this.busy = true
    try {
      this.marker = marker
      const streets = (await this.ctx.streetIndex()).summaries(), health = this.ctx.health(), healthJson = JSON.stringify(health)
      const ids = new Set(streets.map((s) => s.id))
      if (ids.size !== this.sent.size || [...this.sent.keys()].some((id) => !ids.has(id))) {
        this.broadcast({ type: 'streets', streets, health, generatedAt: new Date(this.ctx.now()).toISOString() })
      } else {
        for (const street of streets) if (this.sent.get(street.id) !== JSON.stringify(street)) this.broadcast({ type: 'street', street })
        if (healthJson !== this.health) this.broadcast({ type: 'health', health })
      }
      this.remember(streets, health)
    } finally { this.busy = false }
  }
  close(): void { this.stop(); for (const socket of this.sockets) socket.close(); this.sockets.clear() }

  private remember(streets: StreetSummary[], health: Health): void {
    this.sent = new Map(streets.map((s) => [s.id, JSON.stringify(s)])); this.health = JSON.stringify(health)
    this.marker = `${this.ctx.results.seq()}:${this.ctx.results.configVersion()}`
  }
  private broadcast(message: object): void { for (const socket of this.sockets) send(socket, message) }
  private start(): void {
    if (this.timers.length) return
    const run = (force: boolean) => () => { void this.refresh(force).catch(() => {}) }
    this.timers = [setInterval(run(false), this.options.pollMs ?? 1000), setInterval(run(true), this.options.freshnessMs ?? 5000)]
    for (const timer of this.timers) timer.unref()
  }
  private stop(): void { for (const timer of this.timers) clearInterval(timer); this.timers = []; this.sent.clear() }
}
function send(socket: WebSocket, message: object): void { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message), () => {}) }

export async function websocketRoutes(app: FastifyInstance): Promise<void> {
  app.get('/ws', { websocket: true }, (socket: WebSocket) => { void app.live.add(socket).catch(() => socket.close()) })
}
