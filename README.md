# openclaw-claude-code-relay

A web-based Claude Agent UI with OpenClaw relay mode.

Run Claude agent sessions from your browser — see all thinking, tool calls, and output in real time. When you step away, enable **relay mode** and OpenClaw forwards important events to your chat (Telegram, Signal, Discord, etc.). Reply from your phone and the response feeds back into the running session.

## Architecture

```
[Claude (Anthropic API)]
         ↕
[Express + WebSocket server]
         ↕
[React web frontend]    ← full session view: thinking, tool calls, output
         |
         |  (relay mode ON)
         ↓
   [OpenClaw gateway]
         ↕
   [Your chat app — Telegram / Signal / Discord / etc.]
```

## Features

- **Real-time session view** — streaming text, thinking, tool calls (bash, file read/write), results
- **Multiple sessions** — sidebar with all active/past sessions
- **Relay mode** — step-away switch; pauses are forwarded to OpenClaw for you to answer from your phone
- **Webhook endpoint** — OpenClaw sends replies back via `/api/relay`
- **Dark theme** — Catppuccin Mocha palette
- **Live Edit compatible** — works with `liveedittypescript.etdofresh.com`

## Agent Tools

The agent has access to:
- `bash` — run shell commands (in configurable workdir)
- `read_file` — read file contents
- `write_file` — create/overwrite files
- `list_files` — list directory
- `ask_user` — pause and ask you a question (triggers relay mode notification)

## Setup

```bash
cp .env.example .env
# Fill in ANTHROPIC_API_KEY (required)
# Fill in OPENCLAW_GATEWAY_URL + OPENCLAW_SESSION_KEY for relay mode

npm install
npm run dev
```

Open `http://localhost:5173`

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `ANTHROPIC_API_KEY` | ✅ | Your Anthropic API key |
| `BACKEND_PORT` | No | Express port (default: 3001) |
| `ANTHROPIC_MODEL` | No | Model override (default: claude-sonnet-4-5) |
| `ANTHROPIC_THINKING` | No | Enable extended thinking (true/false) |
| `OPENCLAW_GATEWAY_URL` | Relay | OpenClaw gateway URL (e.g. `http://x1pro:18789`) |
| `OPENCLAW_SESSION_KEY` | Relay | Session key to deliver messages to |
| `RELAY_WEBHOOK_SECRET` | Relay | Webhook auth secret |

## Relay Mode

1. Set `OPENCLAW_GATEWAY_URL` and `OPENCLAW_SESSION_KEY` in your `.env`
2. In the UI, flip the **Relay mode** toggle (bottom of sidebar)
3. Walk away — when the agent needs input, you'll get a message in your chat
4. Reply → it gets forwarded back → agent continues

## Live Edit

Deployed via [liveedittypescript.etdofresh.com](https://liveedittypescript.etdofresh.com/etdofreshai/openclaw-claude-code-relay/)

Set `ANTHROPIC_API_KEY` via the ⚙️ Env editor before running.
