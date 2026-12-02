import type { Writable } from 'node:stream'
import type { ClaudeUserMessageQueue } from './claude-agent-sdk-user-message-queue'

/** Use the sink's write stack so an SDK continuation cannot interleave a host update. */
export function guardClaudeSdkStdin(
  stdin: Writable,
  prepare: ClaudeUserMessageQueue['prepareSdkWrite']
): void {
  const write = stdin.write.bind(stdin)
  stdin.write = (
    chunk: unknown,
    encoding?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void
  ): boolean => {
    let output = chunk
    if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) {
      const line = String(chunk)
      const prepared = prepare(line)
      if (prepared === null) {
        const complete = typeof encoding === 'function' ? encoding : callback
        if (complete) {
          queueMicrotask(() => complete())
        }
        return true
      }
      if (prepared !== line) {
        output = prepared
      }
    }
    return typeof encoding === 'string'
      ? write(output, encoding, callback)
      : write(output, encoding ?? callback)
  }
}
