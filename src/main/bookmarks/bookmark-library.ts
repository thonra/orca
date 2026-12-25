import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AtomicSnapshotWriter } from '../persistence/atomic-snapshot-writer'
import {
  bookmarkLibrarySchema,
  bookmarkMutationSchema,
  type BookmarkDestination,
  type BookmarkPage,
  type BookmarkLibrary,
  type BookmarkMutation
} from '../../shared/project/bookmarks/bookmark-contract'
import {
  informationForScope,
  isBookmarkReviewed,
  scopedBookmarkPage
} from '../../shared/project/bookmarks/bookmark-information'
import { followBookmarkProjects } from '../../shared/project/bookmarks/bookmark-project-succession'

const FILE_NAME = 'bookmarks-v1.json'

export async function readBookmarkLibrary(directory: string): Promise<BookmarkLibrary> {
  let raw: string
  try {
    raw = await readFile(join(directory, FILE_NAME), 'utf8')
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error
    }
    return { version: 1, folders: [], bookmarks: [], information: [] }
  }
  return bookmarkLibrarySchema.parse(JSON.parse(raw))
}

function requireItem<T extends { id: string }>(entries: T[], id: string): T {
  const item = entries.find((entry) => entry.id === id)
  if (!item) {
    throw new Error('This item has been removed. Refresh and try again.')
  }
  return item
}

function removeItem<T extends { id: string }>(entries: T[], id: string): T[] {
  return entries.filter((entry) => entry.id !== id)
}

export class BookmarkLibraryStore {
  private readonly writer: AtomicSnapshotWriter
  private pending = Promise.resolve()
  private revision = 0

  constructor(private readonly directory: string) {
    this.writer = new AtomicSnapshotWriter(() => join(directory, FILE_NAME), { fileMode: 0o600 })
  }

  get committedRevision(): number {
    return this.revision
  }

  read(): Promise<BookmarkLibrary> {
    return readBookmarkLibrary(this.directory)
  }

  mutate(raw: BookmarkMutation): Promise<BookmarkLibrary> {
    const mutation = bookmarkMutationSchema.parse(raw)
    return this.commit((library) => {
      applyMutation(library, mutation)
      return library
    })
  }

  capture(
    destination: BookmarkDestination,
    page: BookmarkPage
  ): Promise<'saved' | 'already-saved'> {
    return this.commit((library) => {
      if (destination.kind === 'global') {
        if (library.bookmarks.some((bookmark) => bookmark.url === page.url)) {
          return 'already-saved'
        }
        applyMutation(library, { type: 'saveGlobal', page, folderId: null }, 'chrome')
      } else {
        const prior = informationForScope(library, destination)?.links.some(
          (link) => link.kind === 'page' && link.url === page.url
        )
        if (prior) {
          return 'already-saved'
        }
        applyMutation(
          library,
          { type: 'savePage', scope: destination, page, purpose: '' },
          'chrome'
        )
      }
      return 'saved'
    })
  }

  private commit<T>(mutate: (library: BookmarkLibrary) => T): Promise<T> {
    const request = this.pending.then(async () => {
      const library = await this.read()
      const result = mutate(library)
      library.revision = (library.revision ?? 0) + 1
      await this.writer.write(() => JSON.stringify(library))
      this.revision = library.revision
      return result
    })
    this.pending = request.then(
      () => undefined,
      () => undefined
    )
    return request
  }
}

function applyMutation(
  library: BookmarkLibrary,
  mutation: BookmarkMutation,
  origin: 'manual' | 'chrome' = 'manual'
): void {
  switch (mutation.type) {
    case 'saveGlobal': {
      if (mutation.folderId !== null) {
        requireItem(library.folders, mutation.folderId)
      }
      const entry = { ...mutation.page, folderId: mutation.folderId }
      if (mutation.id) {
        const stored = requireItem(library.bookmarks, mutation.id)
        Object.assign(stored, entry)
        for (const info of library.information) {
          for (const link of info.links) {
            if (
              link.kind === 'reference' &&
              link.bookmarkId === stored.id &&
              !isBookmarkReviewed(link, stored)
            ) {
              delete link.agentReview
            }
          }
        }
      } else {
        library.bookmarks.push({ ...entry, id: randomUUID(), origin: mutation.origin ?? origin })
      }
      return
    }
    case 'deleteGlobal':
      library.bookmarks = removeItem(library.bookmarks, mutation.id)
      for (const info of library.information) {
        info.links = info.links.filter(
          (link) => link.kind !== 'reference' || link.bookmarkId !== mutation.id
        )
      }
      return
    case 'saveFolder':
      if (mutation.id) {
        requireItem(library.folders, mutation.id).name = mutation.name
      } else {
        library.folders.push({ id: randomUUID(), name: mutation.name })
      }
      return
    case 'deleteFolder':
      library.folders = removeItem(library.folders, mutation.id)
      for (const bookmark of library.bookmarks) {
        if (bookmark.folderId === mutation.id) {
          bookmark.folderId = null
        }
      }
      return
    case 'followProjects':
      library.information = followBookmarkProjects(library.information, mutation.projects)
      return
    case 'describe':
    case 'initializeGroupInfo':
    case 'savePage':
    case 'saveReference':
    case 'reviewLink':
    case 'deleteLink':
    case 'saveSlack':
    case 'deleteSlack':
      break
  }

  const info = informationForScope(library, mutation.scope) ?? {
    scope: mutation.scope,
    description: '',
    links: [],
    slack: []
  }
  const wasNew = !library.information.includes(info)
  switch (mutation.type) {
    case 'initializeGroupInfo': {
      if (info.initializedFromDraft) {
        return
      }
      info.description ||= mutation.description
      const urls = new Set(info.links.map((link) => scopedBookmarkPage(library, link)?.url))
      for (const page of mutation.links) {
        if (!urls.has(page.url)) {
          info.links.push({ ...page, id: randomUUID(), kind: 'page', purpose: '', origin })
          urls.add(page.url)
        }
      }
      info.initializedFromDraft = true
      break
    }
    case 'describe':
      info.description = mutation.description
      break
    case 'savePage': {
      const entry = { ...mutation.page, purpose: mutation.purpose }
      if (mutation.id) {
        const page = requireItem(info.links, mutation.id)
        if (page.kind !== 'page') {
          throw new Error('Edit shared title and URL in Global Bookmarks.')
        }
        Object.assign(page, entry)
        if (!isBookmarkReviewed(page, page)) {
          delete page.agentReview
        }
      } else {
        info.links.push({
          ...entry,
          id: randomUUID(),
          kind: 'page',
          origin: mutation.origin ?? origin
        })
      }
      break
    }
    case 'saveReference': {
      requireItem(library.bookmarks, mutation.bookmarkId)
      const prior = info.links.find(
        (link) =>
          link.kind === 'reference' &&
          link.bookmarkId === mutation.bookmarkId &&
          (!mutation.id || link.id === mutation.id)
      )
      if (prior) {
        if (prior.purpose !== mutation.purpose) {
          delete prior.agentReview
        }
        prior.purpose = mutation.purpose
      } else {
        info.links.push({
          id: randomUUID(),
          kind: 'reference',
          bookmarkId: mutation.bookmarkId,
          purpose: mutation.purpose
        })
      }
      break
    }
    case 'reviewLink': {
      const link = requireItem(info.links, mutation.id)
      if (mutation.review === null) {
        delete link.agentReview
        break
      }
      const page = scopedBookmarkPage(library, link)
      if (!isBookmarkReviewed({ ...link, agentReview: mutation.review }, page)) {
        throw new Error('The link changed. Review its current title, URL, and purpose.')
      }
      link.agentReview = mutation.review
      break
    }
    case 'deleteLink':
      info.links = removeItem(info.links, mutation.id)
      break
    case 'saveSlack':
      if (mutation.id) {
        Object.assign(requireItem(info.slack, mutation.id), mutation.entry)
      } else {
        info.slack.push({ id: randomUUID(), ...mutation.entry })
      }
      break
    case 'deleteSlack':
      info.slack = removeItem(info.slack, mutation.id)
      break
  }
  if (wasNew) {
    library.information.push(info)
  }
}
