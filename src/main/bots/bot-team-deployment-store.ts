import { mkdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import * as z from 'zod'
import { BotTeamDeploySchema, type BotTeamDeploy } from '../../shared/bots/bot-team-deployment'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { BotTeamTargetSchema } from '../../shared/bots/bot-team-target'

const ReceiptSchema = lazyZodSchema(() =>
  z.discriminatedUnion('state', [
    z.object({
      state: z.literal('pending'),
      submission: BotTeamDeploySchema,
      permissions: z.record(z.string(), z.string()).optional(),
      skillRevisions: z
        .record(z.string(), z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(64))
        .optional(),
      projectCreatedAt: z.number().optional(),
      target: BotTeamTargetSchema.optional(),
      originalFingerprint: z.string().optional(),
      retainedBots: z
        .array(z.object({ roleId: z.string(), botId: z.string(), homeWas: z.string().optional() }))
        .optional()
    }),
    z.object({
      state: z.literal('complete'),
      fingerprint: z.string(),
      single: z.boolean(),
      botIds: z.array(z.string()),
      target: BotTeamTargetSchema.optional()
    }),
    z.object({ state: z.literal('abandoned') })
  ])
)

export type BotTeamReceipt = z.infer<typeof ReceiptSchema>
export type PendingBotTeamReceipt = Extract<BotTeamReceipt, { state: 'pending' }>

export function botTeamSubmissionFingerprint(submission: BotTeamDeploy): string {
  return createHash('sha256').update(JSON.stringify(submission)).digest('hex')
}

export async function readBotTeamReceipt(id: string): Promise<BotTeamReceipt | null> {
  const path = join(receiptDirectory(), `${id}.json`)
  const raw = await readFile(path, 'utf8').catch((error: unknown) => {
    if (errnoCodeOrUnknown(error) === 'ENOENT') {
      return null
    }
    throw error
  })
  return raw === null ? null : ReceiptSchema.parse(JSON.parse(raw))
}

export async function writeBotTeamReceipt(id: string, receipt: BotTeamReceipt): Promise<void> {
  const directory = receiptDirectory()
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const path = join(directory, `${id}.json`)
  await writeFileDurable(durableWriteTempPath(path), path, JSON.stringify(receipt), 0o600)
}

function receiptDirectory(): string {
  return join(getCanonicalUserDataPath(), 'bot-team-deployments')
}
