import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  draftGenerationRequestSchema,
  type DraftGenerationFailure
} from '../text-generation/draft-generation'

export const FOLDER_DRAFT_NAME_LIMIT = 100
export const FOLDER_DRAFT_REPO_LIMIT = 100
export const FOLDER_DRAFT_CHILD_LIMIT = 12

const draftName = () =>
  z
    .string()
    .trim()
    .min(1)
    .max(FOLDER_DRAFT_NAME_LIMIT)
    .regex(/^[^\r\n]+$/)
const repoLabel = () => z.string().trim().min(1).max(250)
const suggestedChild = lazyZodSchema(() =>
  z.strictObject({
    repository: repoLabel(),
    displayName: draftName().optional()
  })
)

export const folderDraftRequestSchema = lazyZodSchema(() =>
  draftGenerationRequestSchema
    .extend({
      currentDraft: z.strictObject({
        name: z.string().max(FOLDER_DRAFT_NAME_LIMIT),
        children: suggestedChild.array().max(FOLDER_DRAFT_CHILD_LIMIT),
        context: z.string().max(3000).optional()
      }),
      eligibleRepositories: repoLabel().array().max(FOLDER_DRAFT_REPO_LIMIT)
    })
    .strict()
)

export const folderRefinementSchema = lazyZodSchema(() =>
  z.strictObject({
    reply: z.string().trim().min(1).max(1000),
    draft: z
      .strictObject({
        name: draftName().optional(),
        children: suggestedChild.array().max(FOLDER_DRAFT_CHILD_LIMIT)
      })
      .nullable()
  })
)

export type FolderDraftRequest = z.infer<typeof folderDraftRequestSchema>
export type FolderWorkspaceSuggestion = NonNullable<z.infer<typeof folderRefinementSchema>['draft']>
export type FolderDraftResult =
  | ({ status: 'ready' } & z.infer<typeof folderRefinementSchema>)
  | DraftGenerationFailure
  | { status: 'needs-context' }

export type FolderDraftApi = {
  generate: (request: FolderDraftRequest) => Promise<FolderDraftResult>
  cancel: (requestId: string) => Promise<void>
}
