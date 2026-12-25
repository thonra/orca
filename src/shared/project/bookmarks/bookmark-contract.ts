import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { legacyPlaceOf } from '../../connector-place-names'

const id = lazyZodSchema(() => z.string().min(1).max(256))
export const bookmarkTitle = lazyZodSchema(() => z.string().trim().min(1).max(256))
export const bookmarkPurpose = lazyZodSchema(() => z.string().trim().max(240))
export const bookmarkDescription = lazyZodSchema(() => z.string().trim().max(800))

export function webBookmarkUrl(raw: string): string | null {
  const text = raw.trim()
  if (text.length > 2048) {
    return null
  }
  try {
    const url = new URL(text)
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
      ? url.href
      : null
  } catch {
    return null
  }
}

const bookmarkUrl = lazyZodSchema(() =>
  z.string().transform((raw, ctx) => {
    const url = webBookmarkUrl(raw)
    if (!url) {
      ctx.addIssue({ code: 'custom', message: 'Enter an HTTP or HTTPS URL without credentials.' })
      return z.NEVER
    }
    return url
  })
)

export const bookmarkScopeSchema = lazyZodSchema(() =>
  z.object({ kind: z.enum(['group', 'project']), id })
)
export const bookmarkDestinationSchema = lazyZodSchema(() =>
  z.union([z.object({ kind: z.literal('global') }), bookmarkScopeSchema])
)
export const chromeCaptureDestinationSchema = lazyZodSchema(() =>
  z.union([z.object({ kind: z.literal('open') }), bookmarkDestinationSchema])
)
export const bookmarkPageSchema = lazyZodSchema(() =>
  z.object({ title: bookmarkTitle, url: bookmarkUrl })
)

const bookmarkOrigin = lazyZodSchema(() => z.enum(['manual', 'orca-browser', 'chrome']))
const review = lazyZodSchema(() => bookmarkPageSchema.extend({ purpose: bookmarkPurpose }))

const folder = lazyZodSchema(() => z.object({ id, name: bookmarkTitle }))
const globalBookmark = lazyZodSchema(() =>
  bookmarkPageSchema.extend({ id, folderId: id.nullable(), origin: bookmarkOrigin.optional() })
)
const scopedPage = lazyZodSchema(() =>
  bookmarkPageSchema.extend({
    kind: z.literal('page'),
    id,
    purpose: bookmarkPurpose,
    origin: bookmarkOrigin.optional(),
    agentReview: review.optional()
  })
)
const scopedReference = lazyZodSchema(() =>
  z.object({
    kind: z.literal('reference'),
    id,
    bookmarkId: id,
    purpose: bookmarkPurpose,
    agentReview: review.optional()
  })
)

export function isBookmarkSlackChannel(raw: string): boolean {
  const value = raw.trim()
  return (
    value.length <= 300 && (legacyPlaceOf('slack', value) !== null || /^slack:[^\s]+$/.test(value))
  )
}

const slackChannel = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine(
      isBookmarkSlackChannel,
      'Paste a Slack channel link, channel ID, or Orca Slack reference.'
    )
)
const slackReference = lazyZodSchema(() =>
  z.object({
    id,
    title: bookmarkTitle,
    channel: slackChannel,
    purpose: bookmarkPurpose
  })
)
const information = lazyZodSchema(() =>
  z.object({
    scope: bookmarkScopeSchema,
    /** The project's checkouts, which outlive its ID. Older builds drop this and it is filled in again. */
    repoIds: z.string().array().optional(),
    description: bookmarkDescription,
    initializedFromDraft: z.literal(true).optional(),
    links: z.discriminatedUnion('kind', [scopedPage, scopedReference]).array(),
    slack: slackReference.array()
  })
)

export const bookmarkLibrarySchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    revision: z.int().nonnegative().optional(),
    folders: folder.array(),
    bookmarks: globalBookmark.array(),
    information: information.array()
  })
)

const bookmarkProjectIdentity = lazyZodSchema(() =>
  z.object({ id, repoIds: z.string().array(), earlierIds: z.string().array() })
)

export const bookmarkMutationSchema = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('saveGlobal'),
      page: bookmarkPageSchema,
      folderId: id.nullable(),
      origin: z.literal('orca-browser').optional(),
      id: id.optional()
    }),
    z.object({ type: z.literal('deleteGlobal'), id }),
    z.object({ type: z.literal('saveFolder'), name: bookmarkTitle, id: id.optional() }),
    z.object({ type: z.literal('deleteFolder'), id }),
    z.object({
      type: z.literal('initializeGroupInfo'),
      scope: z.object({ kind: z.literal('group'), id }),
      description: bookmarkDescription,
      links: bookmarkPageSchema.array()
    }),
    z.object({
      type: z.literal('describe'),
      scope: bookmarkScopeSchema,
      description: bookmarkDescription
    }),
    z.object({
      type: z.literal('savePage'),
      scope: bookmarkScopeSchema,
      page: bookmarkPageSchema,
      purpose: bookmarkPurpose,
      origin: z.literal('orca-browser').optional(),
      id: id.optional()
    }),
    z.object({
      type: z.literal('saveReference'),
      scope: bookmarkScopeSchema,
      bookmarkId: id,
      purpose: bookmarkPurpose,
      id: id.optional()
    }),
    z.object({
      type: z.literal('reviewLink'),
      scope: bookmarkScopeSchema,
      id,
      review: review.nullable()
    }),
    z.object({ type: z.literal('deleteLink'), scope: bookmarkScopeSchema, id }),
    z.object({
      type: z.literal('saveSlack'),
      scope: bookmarkScopeSchema,
      entry: slackReference.omit({ id: true }),
      id: id.optional()
    }),
    z.object({ type: z.literal('deleteSlack'), scope: bookmarkScopeSchema, id }),
    z.object({ type: z.literal('followProjects'), projects: bookmarkProjectIdentity.array() })
  ])
)

export type BookmarkScope = z.infer<typeof bookmarkScopeSchema>
export type BookmarkDestination = z.infer<typeof bookmarkDestinationSchema>
export type ChromeCaptureDestination = z.infer<typeof chromeCaptureDestinationSchema>
export type BookmarkAgentReview = z.infer<typeof review>
export type BookmarkOrigin = z.infer<typeof bookmarkOrigin>
export type BookmarkPage = z.infer<typeof bookmarkPageSchema> & { origin?: BookmarkOrigin }
export type BookmarkLibrary = z.infer<typeof bookmarkLibrarySchema>
export type BookmarkMutation = z.infer<typeof bookmarkMutationSchema>
export type BookmarkInformation = z.infer<typeof information>
export type BookmarkProjectIdentity = z.infer<typeof bookmarkProjectIdentity>
export type GlobalBookmark = z.infer<typeof globalBookmark>

export const chromeCaptureMessageSchema = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({ version: z.literal(1), type: z.literal('destinations') }),
    z.object({
      version: z.literal(1),
      type: z.literal('capture'),
      destination: chromeCaptureDestinationSchema,
      page: bookmarkPageSchema
    })
  ])
)

export type ChromeCaptureResult =
  | { destinations: { target: ChromeCaptureDestination; label: string }[] }
  | { outcome: 'destination-unavailable' }
  | { outcome: 'saved' | 'already-saved' | 'opened' | 'reused'; label: string }
