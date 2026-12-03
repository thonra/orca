import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { botHomeFolder, botsRootFolder } from './bot-home'
import { ownPath, within, type Home } from './sharing/bot-share-own-path'

export async function ownTeamBotHome(bot: Pick<Bot, 'folder'>): Promise<Home> {
  const path = botHomeFolder(bot)
  const [root, real] = await Promise.all([realpath(botsRootFolder()), realpath(path)])
  if (real !== join(root, bot.folder) || !within(root, real)) {
    throw new InvalidArgumentError('Reusable files must be owned by the source Bot.')
  }
  return { path, real }
}

export async function readOwnedTeamFile(
  home: Home,
  segments: string[],
  maxBytes: number,
  expectedHash?: string
): Promise<Buffer> {
  const entry = await ownPath(home, ...segments)
  if (!entry || entry === 'linked') {
    throw new Error('team-source-file-not-owned')
  }
  const file = await open(
    entry.own,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const before = await file.stat()
    if (!before.isFile() || before.size > maxBytes) {
      throw new Error('team-source-file-size')
    }
    const buffer = Buffer.alloc(before.size + 1)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    const after = await file.stat()
    const stillOwned = await ownPath(home, ...segments)
    const content = buffer.subarray(0, bytesRead)
    if (
      bytesRead !== before.size ||
      before.mtimeMs !== after.mtimeMs ||
      !stillOwned ||
      stillOwned === 'linked' ||
      stillOwned.own !== entry.own ||
      (expectedHash && createHash('sha256').update(content).digest('hex') !== expectedHash)
    ) {
      throw new Error('team-source-file-changed')
    }
    return content
  } finally {
    await file.close()
  }
}
