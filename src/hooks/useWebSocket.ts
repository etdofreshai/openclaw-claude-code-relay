import { useEffect, useRef, useCallback } from 'react'
import type { WsMessage } from '../types.ts'

export function useWebSocket(onMessage: (msg: WsMessage) => void) {
  const wsRef = useRef<WebSocket | null>(null)
  const onMessageRef = useRef(onMessage)
  onMessageRef.current = onMessage

  const connect = useCallback(() => {
    const base = import.meta.env.BASE_URL.replace(/\/$/, '')
    // Convert http/https to ws/wss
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

    ws.onclose = () => {
      // Reconnect after 2s
      setTimeout(connect, 2000)
    }
  }, [])

  useEffect(() => {
    connect()
    return () => {
      wsRef.current?.close()
    }
  }, [connect])
}
