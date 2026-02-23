import type { AgentSession, AgentEvent } from '../types.js'
import { runAgent, type RunnerHandle } from './agentRunner.js'
import { nanoid } from './utils.js'
import { sendRelayEvent } from './relay.js'

const sessions = new Map<string, AgentSession>()
const runners = new Map<string, RunnerHandle>()
type SessionListener = (sessionId: string, event: AgentEvent) => void

let listener: SessionListener | null = null

export function setSessionListener(fn: SessionListener) {
  listener = fn
}

export function getSessions(): AgentSession[] {
  return Array.from(sessions.values()).sort((a, b) => b.createdAt - a.createdAt)
}

export function getSession(id: string): AgentSession | undefined {
  return sessions.get(id)
}

export function createSession(task: string, workdir: string): AgentSession {
  const id = nanoid()
  const session: AgentSession = {
    id,
    task,
    workdir,
    status: 'running',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    events: [],
  }
  sessions.set(id, session)

  const handle = runAgent(
    task,
    workdir,
    (event) => {
      session.events.push(event)
      session.updatedAt = Date.now()

      if (event.type === 'waiting_for_input') {
        session.status = 'waiting'
        sendRelayEvent(id, 'waiting_for_input', event.text || 'Agent needs input', session.events)
      } else if (event.type === 'error') {
        session.status = 'failed'
        sendRelayEvent(id, 'error', event.text || 'Agent encountered an error', session.events)
      } else if (event.type === 'complete') {
        session.status = 'complete'
        sendRelayEvent(id, 'complete', event.text || 'Task complete', session.events)
      }

      listener?.(id, event)
    },
    (success) => {
      if (session.status === 'running') {
        session.status = success ? 'complete' : 'failed'
      }
      session.updatedAt = Date.now()
      runners.delete(id)
    }
  )

  runners.set(id, handle)

  return session
}

export function sendInput(id: string, input: string): boolean {
  const runner = runners.get(id)
  if (!runner) return false
  const session = sessions.get(id)
  if (session) {
    session.status = 'running'
    session.updatedAt = Date.now()
  }
  runner.sendInput(input)
  return true
}

export function stopSession(id: string): boolean {
  const runner = runners.get(id)
  if (!runner) return false
  runner.abort()
  runners.delete(id)
  const session = sessions.get(id)
  if (session) {
    session.status = 'stopped'
    session.updatedAt = Date.now()
  }
  return true
}
