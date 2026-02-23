import type { AgentEvent, RelayConfig } from '../types.js'

let config: RelayConfig = {
  enabled: false,
  openclawGatewayUrl: process.env.OPENCLAW_GATEWAY_URL || '',
  openclawSessionKey: process.env.OPENCLAW_SESSION_KEY || '',
  openclawGatewayToken: process.env.OPENCLAW_GATEWAY_TOKEN || '',
  httpBasicAuth: process.env.OPENCLAW_HTTP_BASIC_AUTH || '',
  webhookSecret: process.env.RELAY_WEBHOOK_SECRET || '',
}

export function getRelayConfig(): RelayConfig {
  return { ...config }
}

export function updateRelayConfig(updates: Partial<RelayConfig>) {
  config = { ...config, ...updates }
}

export async function sendRelayEvent(
  sessionId: string,
  eventType: string,
  message: string,
  recentEvents: AgentEvent[]
): Promise<void> {
  if (!config.enabled) {
    console.log('[relay] Skipped: relay not enabled')
    return
  }
  if (!config.openclawGatewayUrl) {
    console.log('[relay] Skipped: no gateway URL configured')
    return
  }
  if (!config.openclawSessionKey) {
    console.log('[relay] Skipped: no session key configured')
    return
  }

  const relayMessage = buildRelayMessage(sessionId, eventType, message)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (config.httpBasicAuth) {
    headers['Authorization'] = `Basic ${Buffer.from(config.httpBasicAuth).toString('base64')}`
  }
  if (config.openclawGatewayToken) {
    headers['x-openclaw-token'] = config.openclawGatewayToken
  }

  try {
    let url: string
    let body: string

    if (eventType === 'waiting_for_input') {
      // Use /hooks/agent for messages that need a reply back
      url = `${config.openclawGatewayUrl}/hooks/agent`
      body = JSON.stringify({
        message: relayMessage,
        sessionKey: config.openclawSessionKey,
        deliver: true,
      })
    } else {
      // Use /hooks/wake for fire-and-forget notifications (complete, error)
      url = `${config.openclawGatewayUrl}/hooks/wake`
      body = JSON.stringify({
        text: relayMessage,
        mode: 'now',
      })
    }

    console.log(`[relay] Sending ${eventType} to ${url}`)
    const res = await fetch(url, { method: 'POST', headers, body })
    const resText = await res.text()
    console.log(`[relay] Response ${res.status}: ${resText}`)
  } catch (err) {
    console.error('[relay] Failed to send to OpenClaw:', err)
  }
}

function buildRelayMessage(sessionId: string, eventType: string, message: string): string {
  const tag = sessionId.slice(0, 8)
  switch (eventType) {
    case 'waiting_for_input':
      return `🤖 **Agent needs input** (session: ${tag})\n\n${message}\n\n_Reply to continue the agent session._`
    case 'complete':
      return `✅ **Agent completed** (session: ${tag})\n\n${message}`
    case 'error':
      return `❌ **Agent error** (session: ${tag})\n\n${message}`
    default:
      return `🤖 **Agent update** (session: ${tag})\n\n${message}`
  }
}
