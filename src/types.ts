export type AgentEventType =
  | 'text'
  | 'thinking'
  | 'tool_call'
  | 'tool_result'
  | 'waiting_for_input'
  | 'complete'
  | 'error'
  | 'status'

export interface AgentEvent {
  id: string
  type: AgentEventType
  timestamp: number
  text?: string
  toolName?: string
  toolInput?: unknown
  toolResult?: string
  isError?: boolean
}

export type SessionStatus = 'running' | 'waiting' | 'complete' | 'failed' | 'stopped'

export interface AgentSession {
  id: string
  task: string
  workdir: string
  status: SessionStatus
  createdAt: number
  updatedAt: number
  events: AgentEvent[]
}

export interface RelayConfig {
  enabled: boolean
  openclawGatewayUrl: string
  openclawSessionKey: string
  openclawGatewayToken: string
  httpBasicAuth: string // username:password for nginx basic auth
  webhookSecret: string
}

// WebSocket message types
export type WsMessage =
  | { type: 'session_list'; sessions: AgentSession[] }
  | { type: 'session_update'; session: AgentSession }
  | { type: 'event'; sessionId: string; event: AgentEvent }
  | { type: 'relay_config'; config: RelayConfig }
