import 'dotenv/config'
import express from 'express'
import { WebSocketServer, WebSocket } from 'ws'
import { createServer } from 'http'
import { readdirSync } from 'fs'
import { resolve, dirname, sep } from 'path'
import { homedir } from 'os'
import {
  getSessions,
  getSession,
  createSession,
  sendInput,
  stopSession,
  setSessionListener,
} from './sessions.js'
import { getRelayConfig, updateRelayConfig } from './relay.js'
import type { AgentEvent, WsMessage } from '../types.js'

const PORT = parseInt(process.env.BACKEND_PORT || process.env.PORT || '3001')
const WEBHOOK_SECRET = process.env.RELAY_WEBHOOK_SECRET || ''

const app = express()
app.use(express.json())

const server = createServer(app)
const wss = new WebSocketServer({ server, path: '/ws' })

// --- WebSocket broadcast ---
const clients = new Set<WebSocket>()

function broadcast(msg: WsMessage) {
  const data = JSON.stringify(msg)
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data)
    }
  }
}

wss.on('connection', (ws) => {
  clients.add(ws)
  // Send current session list on connect
  ws.send(JSON.stringify({ type: 'session_list', sessions: getSessions() } as WsMessage))
  ws.send(JSON.stringify({ type: 'relay_config', config: getRelayConfig() } as WsMessage))
  ws.on('close', () => clients.delete(ws))
})

// Forward session events to WebSocket clients
setSessionListener((sessionId: string, event: AgentEvent) => {
  broadcast({ type: 'event', sessionId, event })
  // Also send updated session state
  const session = getSession(sessionId)
  if (session) {
    broadcast({ type: 'session_update', session })
  }
})

// --- REST API ---

// List sessions
app.get('/api/sessions', (_req, res) => {
  res.json(getSessions())
})

// Get session
app.get('/api/sessions/:id', (req, res) => {
  const session = getSession(req.params.id)
  if (!session) return res.status(404).json({ error: 'Not found' })
  res.json(session)
})

// Create session
app.post('/api/sessions', (req, res) => {
  const { task, workdir } = req.body
  if (!task) return res.status(400).json({ error: 'task is required' })
  const session = createSession(task, workdir || process.cwd())
  broadcast({ type: 'session_list', sessions: getSessions() })
  res.status(201).json(session)
})

// Send input to session
app.post('/api/sessions/:id/input', (req, res) => {
  const { input } = req.body
  if (!input) return res.status(400).json({ error: 'input is required' })
  const ok = sendInput(req.params.id, input)
  if (!ok) return res.status(404).json({ error: 'Session not found or not waiting' })
  res.json({ ok: true })
})

// Stop session
app.delete('/api/sessions/:id', (req, res) => {
  const ok = stopSession(req.params.id)
  if (!ok) return res.status(404).json({ error: 'Session not found or already done' })
  const session = getSession(req.params.id)
  if (session) broadcast({ type: 'session_update', session })
  res.json({ ok: true })
})

// Browse directories
app.get('/api/browse', (req, res) => {
  try {
    const rawPath = (req.query.path as string) || homedir()
    const absPath = resolve(rawPath.replace(/^~/, homedir()))
    const entries = readdirSync(absPath, { withFileTypes: true })
      .filter((e) => {
        try { return e.isDirectory() || e.isFile() } catch { return false }
      })
      .map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' as const : 'file' as const }))
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
        return a.name.localeCompare(b.name)
      })

    const parent = dirname(absPath)
    res.json({
      path: absPath,
      parent: parent !== absPath ? parent : null,
      entries,
    })
  } catch (err: unknown) {
    const error = err as Error
    res.status(400).json({ error: error.message })
  }
})

// Get relay config
app.get('/api/relay/config', (_req, res) => {
  res.json(getRelayConfig())
})

// Update relay config
app.put('/api/relay/config', (req, res) => {
  updateRelayConfig(req.body)
  const config = getRelayConfig()
  broadcast({ type: 'relay_config', config })
  res.json(config)
})

// OpenClaw webhook — incoming replies
app.post('/api/relay', (req, res) => {
  const { sessionId, reply, secret } = req.body

  if (WEBHOOK_SECRET && secret !== WEBHOOK_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  if (!sessionId || !reply) {
    return res.status(400).json({ error: 'sessionId and reply required' })
  }

  const ok = sendInput(sessionId, reply)
  if (!ok) return res.status(404).json({ error: 'Session not found or not waiting' })

  res.json({ ok: true })
})

server.listen(PORT, () => {
  console.log(`[server] Express + WebSocket listening on port ${PORT}`)
})
