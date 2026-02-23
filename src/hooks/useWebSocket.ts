import { useEffect, useRef, useCallback } from 'react'
import type { WsMessage } from '../types.ts'

export function useWebSocket(onMessage: (msg: WsMessage) => void) {
  const wsRef = useRef<WebSocket | null>(null)
  const onMessageRef = useRef(onMessage)
  onMessageRef.current = onMessage

  const connect = useCallback(() => {
    const base = import.meta.env.BASE_URL.replace(/\/$/, '')
    const wsBase = window.location.origin.replace(/^http/, 'ws')
    const wsUrl = `${wsBase}${base}/ws`

    const ws = new WebSocket(wsUrl)
    wsRef.current = ws

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data) as WsMessage
        onMessageRef.current(msg)
      } catch {
        // ignore parse errors
      }
    }

    ws.onerror = () => {} // suppress console noise during reconnect

    ws.onclose = () => {
      // Reconnect after 2s
      setTimeout(connect, 2000)
    }
  }, [])

  useEffect(() => {
    // Wait for backend to be ready before first WS connection
    // to avoid proxy errors during Express startup
    const checkBackend = async () => {
      const base = import.meta.env.BASE_URL.replace(/\/$/, '')
      for (let i = 0; i < 10; i++) {
        try {
          const res = await fetch(`${base}/api/sessions`)
          if (res.ok) { connect(); return }
        } catch { /* backend not ready yet */ }
        await new Promise((r) => setTimeout(r, 500))
      }
      // Fall back to connecting anyway after 5s
      connect()
    }
    checkBackend()
    return () => {
      wsRef.current?.close()
    }
  }, [connect])
}
