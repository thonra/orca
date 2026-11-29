import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'

const { values } = parseArgs({
  options: {
    'chrome-data': { type: 'string' },
    'orca-data': { type: 'string' }
  }
})
if (!['darwin', 'linux'].includes(process.platform)) {
  throw new Error('This version of the Send to Orca receiver supports macOS and Linux.')
}
const config = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
const macSupport = join(homedir(), 'Library', 'Application Support')
const mac = process.platform === 'darwin'
const chromeData =
  values['chrome-data'] ??
  (mac ? join(macSupport, 'Google', 'Chrome') : join(config, 'google-chrome'))
const orcaData = resolve(values['orca-data'] ?? join(mac ? macSupport : config, 'orca'))
const directory = resolve(chromeData, 'NativeMessagingHosts')
mkdirSync(directory, { recursive: true })
const manifest = JSON.parse(
  readFileSync(new URL('./extension/manifest.json', import.meta.url), 'utf8')
)
const extensionId = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)))
const origin = `chrome-extension://${extensionId}/`
const stem = 'com.thonra.orca_capture'
const receiver = join(directory, `${stem}.sh`)
const shellQuote = (value) => `'${value.replaceAll("'", "'\\''")}'`
const command = [
  process.execPath,
  fileURLToPath(new URL('./native-host.mjs', import.meta.url)),
  orcaData,
  origin
]
  .map(shellQuote)
  .join(' ')
writeFileSync(receiver, `#!/bin/sh\nexec ${command} "$@"\n`, { mode: 0o700 })
const path = join(directory, `${stem}.json`)
writeFileSync(
  path,
  `${JSON.stringify(
    {
      name: stem,
      description: 'Send to Orca desktop',
      path: receiver,
      type: 'stdio',
      allowed_origins: [origin]
    },
    null,
    2
  )}\n`,
  { mode: 0o600 }
)
process.stdout.write(`Registered ${origin} in ${path}\nOrca profile directory: ${orcaData}\n`)
