import { query } from '@anthropic-ai/claude-agent-sdk'
import { nanoid } from './utils.js'
import type { AgentEvent, AgentEventType } from '../types.js'

export type EventCallback = (event: AgentEvent) => void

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
  const controller = new AbortController()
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
    abort: () => controller.abort(),
    sendInput: (input: string) => {
      if (resolveInput) {
        resolveInput(input)
        resolveInput = null
      }
    },
  }

  // Run the agent loop asynchronously
  ;(async () => {
    emit('status', { text: `Starting agent in ${workdir}` })

    try {
      const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5'

      for await (const message of query({
        prompt: task,
        options: {
          model,
          cwd: workdir,
          allowedTools: [
            'Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep',
            'AskUserQuestion',
          ],
          permissionMode: 'bypassPermissions',
          allowDangerouslySkipPermissions: true,
          includePartialMessages: true,
          abortController: controller,
          maxTurns: 50,
          canUseTool: async (toolName: string, input: any) => {
            if (toolName === 'AskUserQuestion') {
              const questions = input.questions || []
              const questionText = questions.length > 0
                ? questions.map((q: any) => q.question).join('\n')
                : 'Agent needs your input'

              emit('waiting_for_input', { text: questionText, toolInput: input })

              const userAnswer = await new Promise<string>((resolve) => {
                resolveInput = resolve
              })

              const answers: Record<string, string> = {}
              for (const q of questions) {
                answers[q.question] = userAnswer
              }

              return {
                behavior: 'allow' as const,
                updatedInput: { questions, answers },
              }
            }

            return { behavior: 'allow' as const, updatedInput: input }
          },
          hooks: {
            PostToolUse: [{
              hooks: [async (hookInput: any) => {
                if (hookInput.hook_event_name === 'PostToolUse') {
                  const toolName = hookInput.tool_name || 'unknown'
                  const toolResponse = hookInput.tool_response
                  const resultText = typeof toolResponse === 'string'
                    ? toolResponse
                    : JSON.stringify(toolResponse)

                  emit('tool_result', {
                    toolName,
                    toolResult: resultText?.slice(0, 2000) || '(no output)',
                    isError: false,
                  })
                }
                return {}
              }],
            }],
          },
        },
      })) {
        if (controller.signal.aborted) break

        if (message.type === 'system' && 'subtype' in message && message.subtype === 'init') {
          const initMsg = message as any
          emit('status', {
            text: `Session ${initMsg.session_id} initialized (model: ${initMsg.model})`,
          })
        }

        if (message.type === 'stream_event') {
          const evt = (message as any).event
          if (!evt) continue

          if (evt.type === 'content_block_start' && evt.content_block?.type === 'tool_use') {
            emit('tool_call', { toolName: evt.content_block.name })
          }

          if (evt.type === 'content_block_delta') {
            if (evt.delta?.type === 'text_delta') {
              emit('text', { text: evt.delta.text })
            } else if (evt.delta?.type === 'thinking_delta') {
              emit('thinking', { text: evt.delta.thinking })
            }
          }
        }

        if (message.type === 'result') {
          const result = message as any
          if (result.subtype === 'success') {
            emit('complete', { text: result.result || 'Task complete.' })
            onDone(true)
          } else {
            const errors = result.errors || []
            emit('error', {
              text: errors.length > 0
                ? errors.join('; ')
                : `Agent stopped: ${result.subtype}`,
            })
            onDone(false)
          }
          return
        }
      }

      // If we exited the loop without a result (abort)
      if (controller.signal.aborted) {
        emit('status', { text: 'Session stopped.' })
        onDone(false)
      }
    } catch (err: unknown) {
      const error = err as Error
      if (error.name === 'AbortError') {
        emit('status', { text: 'Session stopped.' })
        onDone(false)
      } else {
        emit('error', { text: error.message || String(err) })
        onDone(false)
      }
    }
  })()

  return handle
}
