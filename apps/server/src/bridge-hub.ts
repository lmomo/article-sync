import crypto from 'node:crypto'
import type { WebSocket } from 'ws'
import type {
  BridgeCookie,
  BridgeFetchRequest,
  BridgeFetchResponse,
  BridgeRpcResponse,
  PageFillRequest,
  PageFillResponse,
  UiWsEvent,
  XhsFillRequest,
  XhsFillResponse,
} from '@article-sync/shared'
import type { BridgeRuntime } from '@article-sync/core'

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class BridgeHub implements BridgeRuntime {
  private bridgeWs: WebSocket | null = null
  private extensionVersion: string | undefined
  private connectedAt: number | undefined
  private uiClients = new Set<WebSocket>()
  private pending = new Map<string, PendingCall>()

  isConnected(): boolean {
    return Boolean(this.bridgeWs && this.bridgeWs.readyState === 1)
  }

  getStatus() {
    return {
      connected: this.isConnected(),
      extensionVersion: this.extensionVersion,
      connectedAt: this.connectedAt,
    }
  }

  attachBridgeSocket(ws: WebSocket, version?: string) {
    if (this.bridgeWs && this.bridgeWs !== ws) {
      try {
        this.bridgeWs.close(1000, 'Replaced by newer connection')
      } catch {
        // ignore
      }
    }
    this.bridgeWs = ws
    this.extensionVersion = version
    this.connectedAt = Date.now()
    this.broadcastUi({
      type: 'bridge_status',
      connected: true,
      extensionVersion: this.extensionVersion,
      connectedAt: this.connectedAt,
    })

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Partial<BridgeRpcResponse> & {
          type?: string
          version?: string
        }
        if (msg.type === 'hello') {
          if (msg.version) this.extensionVersion = msg.version
          this.broadcastUi({
            type: 'bridge_status',
            connected: true,
            extensionVersion: this.extensionVersion,
            connectedAt: this.connectedAt,
          })
          return
        }
        if (msg.type === 'heartbeat' || msg.type === 'pong') {
          return
        }
        if (msg.id && this.pending.has(msg.id)) {
          const call = this.pending.get(msg.id)!
          this.pending.delete(msg.id)
          clearTimeout(call.timer)
          if (msg.ok) {
            call.resolve(msg.result)
          } else {
            call.reject(new Error(msg.error || 'Chrome 桥接调用失败'))
          }
        }
      } catch (err) {
        console.error('[BridgeHub] Invalid bridge message:', err)
      }
    })

    ws.on('close', () => {
      if (this.bridgeWs === ws) {
        this.bridgeWs = null
        this.connectedAt = undefined
        // Reject pending RPCs cleanly
        for (const [id, call] of this.pending.entries()) {
          clearTimeout(call.timer)
          call.reject(new Error('Chrome 桥接扩展连接已断开'))
          this.pending.delete(id)
        }
        this.broadcastUi({
          type: 'bridge_status',
          connected: false,
        })
      }
    })
  }

  attachUiSocket(ws: WebSocket) {
    this.uiClients.add(ws)
    ws.send(
      JSON.stringify({
        type: 'bridge_status',
        connected: this.isConnected(),
        extensionVersion: this.extensionVersion,
        connectedAt: this.connectedAt,
      })
    )
    ws.on('close', () => {
      this.uiClients.delete(ws)
    })
  }

  broadcastUi(event: UiWsEvent) {
    const payload = JSON.stringify(event)
    for (const client of this.uiClients) {
      if (client.readyState === 1) {
        client.send(payload)
      }
    }
  }

  private callRpc<T>(method: string, params: unknown, timeoutMs = 45000): Promise<T> {
    if (!this.bridgeWs || this.bridgeWs.readyState !== 1) {
      return Promise.reject(
        new Error('Chrome 桥接扩展未连接！请先在 Chrome 加载并开启「Article Sync 桥接助手」扩展。')
      )
    }

    const id = crypto.randomUUID()
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Chrome 桥接调用超时 (${method})`))
      }, timeoutMs)

      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      })

      this.bridgeWs!.send(JSON.stringify({ id, method, params }))
    })
  }

  fetch(req: BridgeFetchRequest): Promise<BridgeFetchResponse> {
    return this.callRpc<BridgeFetchResponse>('http.fetch', req, req.timeoutMs || 45000)
  }

  getCookies(domain: string): Promise<BridgeCookie[]> {
    return this.callRpc<BridgeCookie[]>('cookies.get', { domain }, 15000)
  }

  async openTab(url: string): Promise<void> {
    await this.callRpc('tabs.open', { url }, 15000)
  }

  fillXiaohongshu(req: XhsFillRequest): Promise<XhsFillResponse> {
    return this.callRpc<XhsFillResponse>('xhs.fill', req, 65000)
  }

  fillPage(req: PageFillRequest): Promise<PageFillResponse> {
    return this.callRpc<PageFillResponse>('page.fill', req, 65000)
  }
}

export const bridgeHub = new BridgeHub()
