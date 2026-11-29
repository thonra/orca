import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { createConnection } from 'node:net'
import { endianness } from 'node:os'
import { isAbsolute, join } from 'node:path'

const MAX_REQUEST = 8192
const MAX_RESPONSE = 500_000
const littleEndian = endianness() === 'LE'
const unavailable = 'Open the Orca desktop selected during receiver setup and retry.'

async function readMessage() {
  const bytes = Buffer.alloc(MAX_REQUEST + 4)
  let received = 0
  for await (const chunk of process.stdin) {
    if (received + chunk.length > bytes.length) {
      throw new Error('The page is too large to send.')
    }
    chunk.copy(bytes, received)
    received += chunk.length
    if (received >= 4) {
      const size = littleEndian ? bytes.readUInt32LE() : bytes.readUInt32BE()
      if (!size || size > MAX_REQUEST || received > size + 4) {
        throw new Error('The receiver got an invalid Chrome message.')
      }
      if (received === size + 4) {
        return JSON.parse(bytes.subarray(4, received).toString('utf8'))
      }
    }
  }
  throw new Error('The receiver got an incomplete Chrome message.')
}

function sendToOrca(profile, params) {
  let metadata
  let endpoint
  try {
    const file = join(profile, 'orca-runtime.json')
    const stat = statSync(file)
    if (stat.uid !== process.getuid() || !stat.isFile() || (stat.mode & 0o077) !== 0) {
      throw new Error(unavailable)
    }
    metadata = JSON.parse(readFileSync(file, 'utf8'))
    endpoint = metadata.transports?.find(({ kind }) => kind === 'unix')?.endpoint
    if (!endpoint || !isAbsolute(endpoint) || !metadata.authToken || !metadata.runtimeId) {
      throw new Error(unavailable)
    }
    const socket = statSync(endpoint)
    if (!socket.isSocket() || socket.uid !== process.getuid()) {
      throw new Error(unavailable)
    }
  } catch {
    throw new Error(unavailable)
  }

  return new Promise((resolve, reject) => {
    const id = randomUUID()
    const socket = createConnection({ path: endpoint })
    let buffer = ''
    let sent = false
    const uncertain = 'Orca did not confirm the action. Check the destination before retrying.'
    const fail = (message) => {
      socket.destroy()
      reject(new Error(message))
    }
    socket.setTimeout(12_000, () => fail(sent ? uncertain : unavailable))
    socket.on('error', () => fail(sent ? uncertain : unavailable))
    socket.on('end', () => fail(sent ? uncertain : unavailable))
    socket.on('connect', () => {
      socket.write(
        `${JSON.stringify({ id, authToken: metadata.authToken, method: 'browser.chromeCapture', params })}\n`
      )
      sent = true
    })
    socket.setEncoding('utf8').on('data', (chunk) => {
      buffer += chunk
      if (buffer.length > MAX_RESPONSE) {
        fail(uncertain)
        return
      }
      const newline = buffer.indexOf('\n')
      if (newline === -1) {
        return
      }
      try {
        const reply = JSON.parse(buffer.slice(0, newline))
        if (reply.id !== id || reply._meta?.runtimeId !== metadata.runtimeId) {
          throw new Error(uncertain)
        }
        if (reply.ok !== true) {
          throw new Error(
            reply.error?.code === 'method_not_found'
              ? 'This Orca build does not support Chrome capture. Open the matching Orca build.'
              : (reply.error?.message ?? uncertain)
          )
        }
        socket.destroy()
        resolve(reply.result)
      } catch (error) {
        fail(error.message)
      }
    })
  })
}

const [profile, expectedOrigin, chromeOrigin] = process.argv.slice(2)
let reply
try {
  if (
    chromeOrigin !== expectedOrigin ||
    !/^chrome-extension:\/\/[a-p]{32}\/$/.test(expectedOrigin)
  ) {
    throw new Error('This Chrome extension is not authorized for the Orca receiver.')
  }
  const params = await readMessage()
  if (params?.version !== 1 || !['destinations', 'capture'].includes(params.type)) {
    throw new Error('Update Send to Orca and its desktop receiver together.')
  }
  reply = { ok: true, result: await sendToOrca(profile, params) }
} catch (error) {
  reply = { ok: false, error: error.message }
}
const payload = Buffer.from(JSON.stringify(reply))
const header = Buffer.alloc(4)
if (littleEndian) {
  header.writeUInt32LE(payload.length)
} else {
  header.writeUInt32BE(payload.length)
}
process.stdout.write(Buffer.concat([header, payload]))
