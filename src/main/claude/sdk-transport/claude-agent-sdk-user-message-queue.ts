import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'

export type ClaudeUserMessageGates = [
  beforeDispatch?: () => Promise<void>,
  beforeWrite?: () => void
]

type QueuedMessage = {
  message: SDKUserMessage
  beforeDispatch?: () => Promise<void>
  beforeWrite?: () => void
  resolve: () => void
  reject: (error: Error) => void
}

type ClaudeUserMessageFailureDisposition = 'unwritten' | 'write-outcome-unknown'

class ClaudeUserMessageFailure extends Error {
  readonly disposition: ClaudeUserMessageFailureDisposition

  constructor(disposition: ClaudeUserMessageFailureDisposition, cause: Error) {
    super(cause.message, { cause })
    this.name = 'ClaudeUserMessageFailure'
    this.disposition = disposition
  }
}

export function claudeUnwrittenUserMessageError(cause: Error): Error {
  return new ClaudeUserMessageFailure('unwritten', cause)
}

export function claudeUserMessageWasProvablyUnwritten(error: unknown): boolean {
  return error instanceof ClaudeUserMessageFailure && error.disposition === 'unwritten'
}

function claudeAmbiguousUserMessageError(cause: Error): Error {
  return new ClaudeUserMessageFailure('write-outcome-unknown', cause)
}

export type ClaudeUserMessageQueue = {
  /** The SDK's streaming-input prompt; it stays open until `end`. */
  messages: AsyncIterable<SDKUserMessage>
  /** Resolves once the SDK has finished writing the frame to the child. */
  push: (message: SDKUserMessage, ...gates: ClaudeUserMessageGates) => Promise<void>
  /** In the SDK's stdin call, after its input iterator and serialization have completed. */
  prepareSdkWrite: (line: string) => string | null
  /** Reject every unsettled frame; an in-flight frame carries an ambiguous write outcome. */
  fail: (error: Error) => void
  end: () => void
  /**
   * Writes each message whole before the next, for a writer other than the SDK. A write that
   * `unwritten` proves never reached the CLI settles its message as unwritten, not ambiguous.
   */
  writeEach: (
    write: (message: SDKUserMessage) => Promise<void>,
    unwritten: (error: Error) => boolean
  ) => Promise<void>
}

const UNCONFIRMED_FRAME_MESSAGE = 'claude stream-json input ended before confirming the frame write'

export function createClaudeUserMessageQueue(): ClaudeUserMessageQueue {
  const queued: QueuedMessage[] = []
  // Retain the frame removed from queued so failures can settle it.
  let inFlight: QueuedMessage | null = null
  let handedOff = false
  let wake: (() => void) | null = null
  let ended = false
  let failure: Error | null = null
  const notify = (): void => {
    wake?.()
    wake = null
  }
  const rejectInFlight = (error: Error): void => {
    const abandoned = inFlight
    inFlight = null
    abandoned?.reject(error)
  }
  const checkWrite = (next: QueuedMessage): boolean => {
    try {
      next.beforeWrite?.()
      return true
    } catch (error) {
      rejectInFlight(error instanceof Error ? error : new Error('claude dispatch refused'))
      return false
    }
  }

  const prepareSdkWrite = (line: string): string | null => {
    const next = inFlight
    const uuid = next?.message.uuid
    if (!next?.beforeWrite || !uuid || !line.includes(uuid)) {
      return line
    }
    // Control frames may interleave with streamed user input.
    const frame: unknown = JSON.parse(line)
    if (
      typeof frame !== 'object' ||
      frame === null ||
      !('type' in frame) ||
      frame.type !== 'user' ||
      !('uuid' in frame) ||
      frame.uuid !== uuid ||
      !('message' in frame) ||
      typeof frame.message !== 'object' ||
      frame.message === null
    ) {
      return line
    }
    if (!checkWrite(next)) {
      return null
    }
    return `${JSON.stringify({
      ...frame,
      message: { ...frame.message, content: next.message.message.content }
    })}\n`
  }

  async function* drain(): AsyncGenerator<SDKUserMessage> {
    for (;;) {
      const next = queued.shift()
      if (next) {
        inFlight = next
        handedOff = false
        if (next.beforeDispatch || next.beforeWrite) {
          try {
            await next.beforeDispatch?.()
            if (failure) {
              throw claudeUnwrittenUserMessageError(failure)
            }
          } catch (error) {
            inFlight = null
            next.reject(error instanceof Error ? error : new Error('claude dispatch refused'))
            continue
          }
        }
        let written = false
        try {
          handedOff = true
          yield next.message
          written = true
        } finally {
          // The SDK may abandon the iterator on write failure; finally must settle the yielded frame.
          if (written) {
            inFlight = null
            // The SDK resumes only after transport.write completes.
            next.resolve()
          } else {
            rejectInFlight(
              claudeAmbiguousUserMessageError(failure ?? new Error(UNCONFIRMED_FRAME_MESSAGE))
            )
          }
        }
        continue
      }
      if (ended || failure) {
        return
      }
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
  }

  const writeEach: ClaudeUserMessageQueue['writeEach'] = async (write, unwritten) => {
    const frames = drain()
    for (;;) {
      let next: IteratorResult<SDKUserMessage> | null = await frames.next()
      if (next.done) {
        return
      }
      if (inFlight && !checkWrite(inFlight)) {
        continue
      }
      try {
        await write(next.value)
        // Avoid holding the last message and its images while waiting for another.
        next = null
      } catch (error) {
        const cause = error instanceof Error ? error : new Error(String(error))
        const entry = inFlight
        if (entry && unwritten(cause)) {
          inFlight = null
          handedOff = false
          entry.reject(claudeUnwrittenUserMessageError(cause))
        }
        await frames.return(undefined)
        throw cause
      }
    }
  }

  return {
    writeEach,
    prepareSdkWrite,
    messages: drain(),
    push: (message, beforeDispatch, beforeWrite) =>
      new Promise<void>((resolve, reject) => {
        if (failure) {
          reject(claudeUnwrittenUserMessageError(failure))
          return
        }
        queued.push({ message, beforeDispatch, beforeWrite, resolve, reject })
        notify()
      }),
    fail: (error) => {
      failure ??= error
      for (const entry of queued.splice(0)) {
        entry.reject(claudeUnwrittenUserMessageError(error))
      }
      // Reject handed-off frames even if the pump stalls; pending authorization must unwind first.
      if (handedOff) {
        rejectInFlight(claudeAmbiguousUserMessageError(error))
      }
      notify()
    },
    end: () => {
      ended = true
      notify()
    }
  }
}
