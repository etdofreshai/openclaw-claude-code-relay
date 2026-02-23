import type { AgentEvent, RelayConfig } from '../types.js'

let config: RelayConfig = {
  enabled: false,
  openclawGatewayUrl: process.env.OPENCLAW_GATEWAY_URL || '',
  openclawSessionKey: process.env.OPENCLAW_SESSION_KEY || '',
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
  if (!config.enabled || !config.openclawGatewayUrl || !config.openclawSessionKey) return

  // Build context from last few events
  const contextEvents = recentEvents.slice(-10)
  const context = contextEvents
    .map((e) => {
      if (e.type === 'text') return e.text || ''
      if (e.type === 'tool_call') return `[calling ${e.toolName}]`
      if (e.type === 'tool_result') return `[${e.toolName} result: ${(e.toolResult || '').slice(0, 200)}]`
      return ''
    })
    .filter(Boolean)
    .join('\n')
    .slice(-500)

  const body = {
    sessionId,
    event: eventType,
    message,
    context,
  }

  try {
    const url = `${config.openclawGatewayUrl}/api/sessions/${encodeURIComponent(config.openclawSessionKey)}/messages`
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: buildRelayMessage(sessionId, eventType, message),
      }),
    })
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
