import { useState, useReducer, useCallback, useRef, useEffect } from 'react'
import type { AgentSession, AgentEvent, RelayConfig, WsMessage } from './types.ts'
import { useWebSocket } from './hooks/useWebSocket.ts'

// --- State ---
interface AppState {
  sessions: AgentSession[]
  activeSessionId: string | null
  relayConfig: RelayConfig
  showRelayConfig: boolean
}

type AppAction =
  | { type: 'SET_SESSIONS'; sessions: AgentSession[] }
  | { type: 'UPDATE_SESSION'; session: AgentSession }
  | { type: 'ADD_EVENT'; sessionId: string; event: AgentEvent }
  | { type: 'SET_ACTIVE'; id: string | null }
  | { type: 'SET_RELAY_CONFIG'; config: RelayConfig }
  | { type: 'TOGGLE_RELAY_PANEL' }

function reducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_SESSIONS': {
      return { ...state, sessions: action.sessions }
    }
    case 'UPDATE_SESSION': {
      const sessions = state.sessions.map((s) =>
        s.id === action.session.id ? action.session : s
      )
      // Add if not exists
      if (!sessions.find((s) => s.id === action.session.id)) {
        sessions.unshift(action.session)
      }
      return { ...state, sessions }
    }
    case 'ADD_EVENT': {
      const sessions = state.sessions.map((s) => {
        if (s.id !== action.sessionId) return s
        if (s.events.some((e) => e.id === action.event.id)) return s
        return { ...s, events: [...s.events, action.event] }
      })
      return { ...state, sessions }
    }
    case 'SET_ACTIVE': {
      return { ...state, activeSessionId: action.id }
    }
    case 'SET_RELAY_CONFIG': {
      return { ...state, relayConfig: action.config }
    }
    case 'TOGGLE_RELAY_PANEL': {
      return { ...state, showRelayConfig: !state.showRelayConfig }
    }
    default:
      return state
  }
}

const initialState: AppState = {
  sessions: [],
  activeSessionId: null,
  relayConfig: { enabled: false, openclawGatewayUrl: '', openclawSessionKey: '', openclawGatewayToken: '', httpBasicAuth: '', webhookSecret: '' },
  showRelayConfig: false,
}

// --- API helpers ---
const base = () => import.meta.env.BASE_URL.replace(/\/$/, '')

async function apiPost(path: string, body: unknown) {
  const res = await fetch(`${base()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return res.json()
}

async function apiPut(path: string, body: unknown) {
  const res = await fetch(`${base()}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return res.json()
}

async function apiDelete(path: string) {
  const res = await fetch(`${base()}${path}`, { method: 'DELETE' })
  return res.json()
}

// --- API helpers (GET) ---
async function apiGet(path: string) {
  const res = await fetch(`${base()}${path}`)
  return res.json()
}

// --- Components ---

interface BrowseEntry { name: string; type: 'file' | 'dir' }

function DirectoryBrowser({
  initialPath,
  onSelect,
  onClose,
}: {
  initialPath: string
  onSelect: (path: string) => void
  onClose: () => void
}) {
  const [currentPath, setCurrentPath] = useState(initialPath || '')
  const [entries, setEntries] = useState<BrowseEntry[]>([])
  const [parentPath, setParentPath] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const loadDir = useCallback(async (path?: string) => {
    setLoading(true)
    setError('')
    try {
      const query = path ? `?path=${encodeURIComponent(path)}` : ''
      const data = await apiGet(`/api/browse${query}`)
      if (data.error) {
        setError(data.error)
      } else {
        setCurrentPath(data.path)
        setParentPath(data.parent)
        setEntries(data.entries)
      }
    } catch {
      setError('Failed to load directory')
    }
    setLoading(false)
  }, [])

  useEffect(() => { loadDir(initialPath || undefined) }, [])

  const pathSegments = currentPath.split(/[\\/]/).filter(Boolean)

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content dir-browser" onClick={(e) => e.stopPropagation()}>
        <div className="dir-browser-header">
          <h2>Select Directory</h2>
          <button className="btn-icon" onClick={onClose}>✕</button>
        </div>

        {/* Breadcrumb */}
        <div className="dir-breadcrumb">
          {currentPath.startsWith('/') && (
            <span className="breadcrumb-seg" onClick={() => loadDir('/')}>
              /
            </span>
          )}
          {pathSegments.map((seg, i) => {
            const partial = currentPath.startsWith('/')
              ? '/' + pathSegments.slice(0, i + 1).join('/')
              : pathSegments.slice(0, i + 1).join('\\')
            return (
              <span key={i}>
                <span className="breadcrumb-sep">/</span>
                <span className="breadcrumb-seg" onClick={() => loadDir(partial)}>
                  {seg}
                </span>
              </span>
            )
          })}
        </div>

        {error && <div className="dir-error">{error}</div>}

        {/* Entry list */}
        <div className="dir-entries">
          {loading && <div className="dir-loading">Loading...</div>}
          {!loading && parentPath && (
            <div className="dir-entry dir-entry-dir" onClick={() => loadDir(parentPath)}>
              📂 ..
            </div>
          )}
          {!loading && entries
            .filter((e) => e.type === 'dir')
            .map((e) => (
              <div key={e.name} className="dir-entry dir-entry-dir" onClick={() => {
                const sep = currentPath.includes('\\') ? '\\' : '/'
                loadDir(currentPath + sep + e.name)
              }}>
                📁 {e.name}
              </div>
            ))}
        </div>

        {/* Footer */}
        <div className="dir-browser-footer">
          <div className="dir-current-path">{currentPath}</div>
          <button className="btn-primary" onClick={() => onSelect(currentPath)}>
            Select
          </button>
        </div>
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: AgentSession['status'] }) {
  return <span className={`status-badge status-${status}`}>{status}</span>
}

function EventBlock({ event }: { event: AgentEvent }) {
  switch (event.type) {
    case 'text':
      return <div className="event-block event-text">{event.text}</div>
    case 'thinking':
      return <div className="event-block event-thinking">💭 {event.text}</div>
    case 'tool_call':
      return (
        <div className="event-block event-tool-call">
          🔧 <strong>{event.toolName}</strong>
          {event.toolInput != null && (
            <span> ({JSON.stringify(event.toolInput).slice(0, 120)})</span>
          )}
        </div>
      )
    case 'tool_result':
      return (
        <div className={`event-block event-tool-result${event.isError ? ' is-error' : ''}`}>
          {event.isError ? '❌' : '✅'} <strong>{event.toolName}</strong>:{' '}
          {(event.toolResult || '').slice(0, 500)}
          {(event.toolResult || '').length > 500 && ' ...'}
        </div>
      )
    case 'waiting_for_input':
      return (
        <div className="event-block event-waiting">
          ⏸ <strong>Waiting for input:</strong> {event.text}
        </div>
      )
    case 'complete':
      return (
        <div className="event-block event-complete">
          ✅ <strong>Complete:</strong> {event.text}
        </div>
      )
    case 'error':
      return (
        <div className="event-block event-error">
          ❌ <strong>Error:</strong> {event.text}
        </div>
      )
    case 'status':
      return <div className="event-block event-status">ℹ️ {event.text}</div>
    default:
      return null
  }
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState)
  const [taskInput, setTaskInput] = useState('')
  const [workdirInput, setWorkdirInput] = useState(() => localStorage.getItem('lastWorkdir') || '')
  const [userInput, setUserInput] = useState('')
  const [relayDraft, setRelayDraft] = useState<RelayConfig | null>(null)
  const [showBrowser, setShowBrowser] = useState(false)
  const streamRef = useRef<HTMLDivElement>(null)

  const activeSession = state.sessions.find((s) => s.id === state.activeSessionId) || null

  // Auto-scroll stream
  useEffect(() => {
    if (streamRef.current) {
      streamRef.current.scrollTop = streamRef.current.scrollHeight
    }
  }, [activeSession?.events.length])

  // Handle WebSocket messages
  const handleWsMessage = useCallback((msg: WsMessage) => {
    switch (msg.type) {
      case 'session_list':
        dispatch({ type: 'SET_SESSIONS', sessions: msg.sessions })
        break
      case 'session_update':
        dispatch({ type: 'UPDATE_SESSION', session: msg.session })
        break
      case 'event':
        dispatch({ type: 'ADD_EVENT', sessionId: msg.sessionId, event: msg.event })
        break
      case 'relay_config':
        dispatch({ type: 'SET_RELAY_CONFIG', config: msg.config })
        setRelayDraft(msg.config)
        break
    }
  }, [])

  useWebSocket(handleWsMessage)

  // Start session
  const startSession = async () => {
    if (!taskInput.trim()) return
    const wd = workdirInput.trim()
    if (wd) localStorage.setItem('lastWorkdir', wd)
    const session = await apiPost('/api/sessions', {
      task: taskInput.trim(),
      workdir: wd || undefined,
    })
    dispatch({ type: 'UPDATE_SESSION', session })
    dispatch({ type: 'SET_ACTIVE', id: session.id })
    setTaskInput('')
  }

  // Send input
  const sendUserInput = async () => {
    if (!activeSession || !userInput.trim()) return
    await apiPost(`/api/sessions/${activeSession.id}/input`, { input: userInput.trim() })
    setUserInput('')
  }

  // Stop session
  const stopActiveSession = async () => {
    if (!activeSession) return
    await apiDelete(`/api/sessions/${activeSession.id}`)
  }

  // Save relay config
  const saveRelayConfig = async () => {
    if (!relayDraft) return
    const config = await apiPut('/api/relay/config', relayDraft)
    dispatch({ type: 'SET_RELAY_CONFIG', config })
  }

  const isWaiting = activeSession?.status === 'waiting'
  const isRunning = activeSession?.status === 'running'

  return (
    <div className="app-layout">
      {/* Sidebar */}
      <div className="sidebar">
        <div className="sidebar-header">
          <h1>🐾 Claude Relay</h1>
          <button
            className="btn-icon"
            title="Toggle relay settings"
            onClick={() => dispatch({ type: 'TOGGLE_RELAY_PANEL' })}
          >
            ⚙️
          </button>
        </div>

        {/* Session list */}
        <div className="session-list">
          {state.sessions.length === 0 && (
            <div style={{ color: 'var(--overlay0)', fontSize: '12px', padding: '8px', fontStyle: 'italic' }}>
              No sessions yet
            </div>
          )}
          {state.sessions.map((s) => (
            <div
              key={s.id}
              className={`session-item${s.id === state.activeSessionId ? ' active' : ''}`}
              onClick={() => dispatch({ type: 'SET_ACTIVE', id: s.id })}
            >
              <div className="session-task">{s.task}</div>
              <div className="session-meta">
                <StatusBadge status={s.status} />
                <span>{new Date(s.createdAt).toLocaleTimeString()}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Relay toggle */}
        <div className="sidebar-footer">
          <label className="relay-toggle">
            <div className={`relay-dot${state.relayConfig.enabled ? ' active' : ''}`} />
            <input
              type="checkbox"
              checked={state.relayConfig.enabled}
              onChange={(e) => {
                const config = { ...state.relayConfig, enabled: e.target.checked }
                dispatch({ type: 'SET_RELAY_CONFIG', config })
                apiPut('/api/relay/config', config)
              }}
            />
            Relay mode {state.relayConfig.enabled ? 'ON' : 'OFF'}
          </label>
        </div>

        {/* Relay config panel */}
        {state.showRelayConfig && relayDraft && (
          <div className="relay-config-panel">
            <label>OpenClaw Gateway URL</label>
            <input
              value={relayDraft.openclawGatewayUrl}
              onChange={(e) => setRelayDraft({ ...relayDraft, openclawGatewayUrl: e.target.value })}
              placeholder="http://localhost:18789"
            />
            <label>Session Key</label>
            <input
              value={relayDraft.openclawSessionKey}
              onChange={(e) => setRelayDraft({ ...relayDraft, openclawSessionKey: e.target.value })}
              placeholder="agent:main:..."
            />
            <label>Gateway Token</label>
            <input
              type="password"
              value={relayDraft.openclawGatewayToken}
              onChange={(e) => setRelayDraft({ ...relayDraft, openclawGatewayToken: e.target.value })}
              placeholder="OpenClaw hooks token"
            />
            <label>HTTP Basic Auth</label>
            <input
              type="password"
              value={relayDraft.httpBasicAuth}
              onChange={(e) => setRelayDraft({ ...relayDraft, httpBasicAuth: e.target.value })}
              placeholder="username:password"
            />
            <label>Webhook Secret</label>
            <input
              type="password"
              value={relayDraft.webhookSecret}
              onChange={(e) => setRelayDraft({ ...relayDraft, webhookSecret: e.target.value })}
            />
            <button className="btn-primary" style={{ marginTop: '10px', width: '100%' }} onClick={saveRelayConfig}>
              Save
            </button>
          </div>
        )}
      </div>

      {/* Main panel */}
      <div className="main-panel">
        {/* Top bar */}
        {activeSession && (
          <div className="topbar">
            <div className="topbar-title">{activeSession.task}</div>
            <StatusBadge status={activeSession.status} />
            {(isRunning || isWaiting) && (
              <button className="btn-danger" onClick={stopActiveSession}>
                Stop
              </button>
            )}
          </div>
        )}

        {/* New session form */}
        <div className="new-session-form">
          <textarea
            value={taskInput}
            onChange={(e) => setTaskInput(e.target.value)}
            placeholder="Describe a task for the agent... (e.g. 'Create a TypeScript function that...')"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) startSession()
            }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
              <input
                style={{
                  background: 'var(--surface0)',
                  border: '1px solid var(--surface1)',
                  borderRadius: '6px',
                  color: 'var(--text)',
                  fontFamily: 'inherit',
                  fontSize: '12px',
                  padding: '6px 8px',
                  outline: 'none',
                  flex: 1,
                  minWidth: 0,
                }}
                value={workdirInput}
                onChange={(e) => setWorkdirInput(e.target.value)}
                placeholder="workdir (optional)"
              />
              <button
                className="btn-icon"
                title="Browse directories"
                onClick={() => setShowBrowser(true)}
                style={{ fontSize: '14px', padding: '4px 6px' }}
              >
                📁
              </button>
            </div>
            <button className="btn-primary" onClick={startSession} disabled={!taskInput.trim()}>
              ▶ Run
            </button>
          </div>
        </div>

        {/* Event stream */}
        <div className="event-stream" ref={streamRef}>
          {!activeSession ? (
            <div className="empty-state">
              <div className="empty-state-icon">🤖</div>
              <div className="empty-state-text">Start a session above</div>
            </div>
          ) : (
            activeSession.events.map((e) => <EventBlock key={e.id} event={e} />)
          )}
        </div>

        {/* Input box */}
        <div className={`input-box${!isWaiting ? ' hidden' : ''}`}>
          <span style={{ color: 'var(--yellow)', fontSize: '12px', whiteSpace: 'nowrap' }}>
            ⏸ Reply:
          </span>
          <input
            value={userInput}
            onChange={(e) => setUserInput(e.target.value)}
            placeholder="Type your response..."
            onKeyDown={(e) => { if (e.key === 'Enter') sendUserInput() }}
            autoFocus={isWaiting}
          />
          <button className="btn-primary" onClick={sendUserInput} disabled={!userInput.trim()}>
            Send
          </button>
        </div>
      </div>

      {/* Directory browser modal */}
      {showBrowser && (
        <DirectoryBrowser
          initialPath={workdirInput || localStorage.getItem('lastWorkdir') || ''}
          onSelect={(path) => {
            setWorkdirInput(path)
            localStorage.setItem('lastWorkdir', path)
            setShowBrowser(false)
          }}
          onClose={() => setShowBrowser(false)}
        />
      )}
    </div>
  )
}
