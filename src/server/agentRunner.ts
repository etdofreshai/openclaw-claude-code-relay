import Anthropic from '@anthropic-ai/sdk'
import { execSync, exec } from 'child_process'
import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs'
import { join, resolve } from 'path'
import { nanoid } from './utils.js'
import type { AgentEvent, AgentEventType } from '../types.js'

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

export type EventCallback = (event: AgentEvent) => void

// Tool definitions
const tools: Anthropic.Tool[] = [
  {
    name: 'bash',
    description: 'Execute a bash command and return its output',
    input_schema: {
      type: 'object' as const,
      properties: {
        command: { type: 'string', description: 'The bash command to run' },
        timeout_ms: { type: 'number', description: 'Timeout in milliseconds (default 30000)' },
      },
      required: ['command'],
    },
  },
  {
    name: 'read_file',
    description: 'Read the contents of a file',
    input_schema: {
      type: 'object' as const,
      properties: {
        path: { type: 'string', description: 'File path (relative to workdir or absolute)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Write content to a file (creates or overwrites)',
    input_schema: {
      type: 'object' as const,
      properties: {
        path: { type: 'string', description: 'File path (relative to workdir or absolute)' },
        content: { type: 'string', description: 'Content to write' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'list_files',
    description: 'List files in a directory',
    input_schema: {
      type: 'object' as const,
      properties: {
        path: { type: 'string', description: 'Directory path (relative to workdir or absolute)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'ask_user',
    description: 'Ask the user a question when you need clarification or input to proceed',
    input_schema: {
      type: 'object' as const,
      properties: {
        question: { type: 'string', description: 'The question to ask the user' },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of choices for the user',
        },
      },
      required: ['question'],
    },
  },
]

function executeTool(
  toolName: string,
  toolInput: Record<string, unknown>,
  workdir: string
): string {
  try {
    if (toolName === 'bash') {
      const command = toolInput.command as string
      const timeout = (toolInput.timeout_ms as number) || 30000
      const output = execSync(command, {
        cwd: workdir,
        timeout,
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 * 10,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      return output || '(no output)'
    }

    if (toolName === 'read_file') {
      const filePath = toolInput.path as string
      const absPath = filePath.startsWith('/') ? filePath : join(workdir, filePath)
      return readFileSync(absPath, 'utf8')
    }

    if (toolName === 'write_file') {
      const filePath = toolInput.path as string
      const content = toolInput.content as string
      const absPath = filePath.startsWith('/') ? filePath : join(workdir, filePath)
      writeFileSync(absPath, content, 'utf8')
      return `Wrote ${content.length} bytes to ${absPath}`
    }

    if (toolName === 'list_files') {
      const dirPath = toolInput.path as string
      const absPath = dirPath.startsWith('/') ? dirPath : join(workdir, dirPath)
      const entries = readdirSync(absPath, { withFileTypes: true })
      return entries
        .map((e) => `${e.isDirectory() ? 'd' : 'f'} ${e.name}`)
        .join('\n')
    }

    return `Unknown tool: ${toolName}`
  } catch (err: unknown) {
    const error = err as { message?: string; stdout?: string; stderr?: string; status?: number }
    let msg = error.message || String(err)
    if (error.stdout) msg += `\nstdout: ${error.stdout}`
    if (error.stderr) msg += `\nstderr: ${error.stderr}`
    return `Error: ${msg}`
  }
}

export interface RunnerHandle {
  abort: () => void
  sendInput: (input: string) => void
}

export function runAgent(
  task: string,
  workdir: string,
  onEvent: EventCallback,
  onDone: (success: boolean) => void
): RunnerHandle {
  let aborted = false
  let resolveInput: ((val: string) => void) | null = null

  function emit(type: AgentEventType, data: Partial<AgentEvent> = {}): AgentEvent {
    const event: AgentEvent = {
      id: nanoid(),
      type,
      timestamp: Date.now(),
      ...data,
    }
    onEvent(event)
    return event
  }

  const handle: RunnerHandle = {
    abort: () => { aborted = true },
    sendInput: (input: string) => {
      if (resolveInput) {
        resolveInput(input)
        resolveInput = null
      }
    },
  }

  // Run the agentic loop asynchronously
  ;(async () => {
    const messages: Anthropic.MessageParam[] = [
      { role: 'user', content: task },
    ]

    emit('status', { text: `Starting agent in ${workdir}` })

    try {
      while (!aborted) {
        // Call Claude with streaming
        let fullText = ''
        let fullThinking = ''
        const toolCalls: Array<{ id: string; name: string; inputJson: string }> = []
        let currentToolCall: { id: string; name: string; inputJson: string } | null = null

        const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5'
        const useThinking = process.env.ANTHROPIC_THINKING === 'true'
        const stream = await client.messages.stream({
          model,
          max_tokens: 8096,
          ...(useThinking ? { thinking: { type: 'enabled' as const, budget_tokens: 2000 } } : {}),
          tools,
          messages,
        })

        for await (const event of stream) {
          if (aborted) break

          if (event.type === 'content_block_start') {
            const block = event.content_block
            if (block.type === 'thinking') {
              fullThinking = ''
            } else if (block.type === 'tool_use') {
              currentToolCall = { id: block.id, name: block.name, inputJson: '' }
            }
          } else if (event.type === 'content_block_delta') {
            const delta = event.delta
            if (delta.type === 'thinking_delta') {
              fullThinking += delta.thinking
              emit('thinking', { text: delta.thinking })
            } else if (delta.type === 'text_delta') {
              fullText += delta.text
              emit('text', { text: delta.text })
            } else if (delta.type === 'input_json_delta' && currentToolCall) {
              currentToolCall.inputJson += delta.partial_json
            }
          } else if (event.type === 'content_block_stop') {
            if (currentToolCall) {
              toolCalls.push(currentToolCall)
              currentToolCall = null
            }
          }
        }

        const finalMessage = await stream.finalMessage()
        if (aborted) break

        // Add assistant message to history
        messages.push({ role: 'assistant', content: finalMessage.content })

        // Check stop reason
        if (finalMessage.stop_reason === 'end_turn') {
          emit('complete', { text: fullText || 'Task complete.' })
          onDone(true)
          return
        }

        if (finalMessage.stop_reason !== 'tool_use') {
          emit('complete', { text: `Stopped: ${finalMessage.stop_reason}` })
          onDone(true)
          return
        }

        // Process tool calls
        const toolResults: Anthropic.ToolResultBlockParam[] = []

        for (const tc of toolCalls) {
          if (aborted) break

          let parsedInput: Record<string, unknown> = {}
          try {
            parsedInput = JSON.parse(tc.inputJson || '{}')
          } catch {
            parsedInput = {}
          }

          emit('tool_call', { toolName: tc.name, toolInput: parsedInput })

          let result: string
          if (tc.name === 'ask_user') {
            // Pause and wait for user input
            emit('waiting_for_input', {
              text: parsedInput.question as string,
              toolInput: parsedInput,
            })

            // Wait for user reply
            result = await new Promise<string>((resolve) => {
              resolveInput = resolve
            })

            if (aborted) break
          } else {
            result = executeTool(tc.name, parsedInput, workdir)
          }

          emit('tool_result', {
            toolName: tc.name,
            toolResult: result,
            isError: result.startsWith('Error:'),
          })

          toolResults.push({
            type: 'tool_result',
            tool_use_id: tc.id,
            content: result,
          })
        }

        if (aborted) break

        messages.push({ role: 'user', content: toolResults })
      }

      if (aborted) {
        emit('status', { text: 'Session stopped.' })
        onDone(false)
      }
    } catch (err: unknown) {
      const error = err as Error
      emit('error', { text: error.message || String(err) })
      onDone(false)
    }
  })()

  return handle
}
