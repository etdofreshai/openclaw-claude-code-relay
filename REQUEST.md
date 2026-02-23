# openclaw-claude-code-relay

## What Is This?

A web-based Claude Agent SDK UI with OpenClaw relay mode.

Run Claude Code / Claude Agent SDK sessions from a browser — see all thinking, tool calls, and output in real time. When you step away, flip on "relay mode" and OpenClaw forwards important events to your main chat session (Telegram, Signal, Discord — wherever you are). Reply from your phone and the response feeds back into the running session.

## Architecture

```
[Claude Agent SDK]
       ↕
[Express API server]
       ↕
[React web frontend]  ←— full session view: thinking, tool calls, output
       |
       |  (when relay mode is ON)
       ↓
  [OpenClaw gateway]
       ↕
  [Your chat app — Telegram / Signal / Discord / etc.]
```

## Features

### Web Frontend
- Real-time session view: streaming output, tool calls, thinking (all rendered)
- Start/stop/restart agent sessions
- Input text field to answer questions directly from browser
- **Relay mode toggle** — "stepping away" switch that enables OpenClaw forwarding
- Session history (multiple concurrent sessions)

### Express API / Backend
- Wraps Claude Agent SDK as an HTTP+WebSocket API
- Streams events to the frontend in real time
- Accepts input to feed back into running sessions
- Webhook endpoint for OpenClaw to deliver replies

### OpenClaw Integration
- When relay mode is ON, forwards these events to OpenClaw:
  - Agent needs input / asks a question
  - Session completes (with summary)
  - Session fails (with error)
  - Long silence / stuck detection (configurable timeout)
- OpenClaw delivers to your active chat channel (channel-agnostic)
- Replies from OpenClaw come back via webhook → fed into agent stdin

## Tech Stack
- Frontend: Vite + React + TypeScript
- Backend: Express + TypeScript
- Agent: `@anthropic-ai/claude-code` (Claude Agent SDK)
- Live Edit compatible (`allowedHosts: true`, `BACKEND_PORT` env var)

## Non-Goals
- Not Telegram-specific — OpenClaw handles all channel routing
- Not a replacement for Claude Code CLI — just a web UI + relay layer on top

## Setup
- `ANTHROPIC_API_KEY` env var for Claude
- `OPENCLAW_GATEWAY_URL` + `OPENCLAW_SESSION_KEY` for relay mode
- `RELAY_WEBHOOK_SECRET` for incoming webhook auth

## Deployment
- Runs locally on dev machine (same machine as Claude Agent SDK)
- Accessible via Live Edit proxy: `https://liveedittypescript.etdofresh.com/etdofreshai/openclaw-claude-code-relay/`
