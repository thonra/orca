import { z } from 'zod'

export const BROWSER_TAB_ACTION_TEXT_LIMIT = 2_400

export const browserTabActionDocumentSchema = z.object({
  committedUrl: z.string(),
  documentRevision: z.string(),
  text: z.string().max(BROWSER_TAB_ACTION_TEXT_LIMIT).nullable(),
  textCompleteness: z.enum(['complete', 'truncated', 'unknown']),
  inputState: z.enum(['clear', 'present', 'unknown']),
  partitionId: z.string().nullable()
})

export type BrowserTabActionDocument = z.infer<typeof browserTabActionDocumentSchema>
