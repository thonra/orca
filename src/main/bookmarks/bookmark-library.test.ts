import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { BookmarkLibraryStore } from './bookmark-library'
import {
  informationForScope,
  scopedBookmarkPage,
  searchGlobalBookmarks
} from '../../shared/project/bookmarks/bookmark-information'
import {
  workspaceBookmarkContext,
  workspaceBookmarkSources
} from '../../shared/project/bookmarks/workspace-bookmark-context'

it('replaying a Group Info draft after restart preserves the latest owner edits', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'orca-bookmarks-draft-'))
  try {
    const writer = new BookmarkLibraryStore(directory)
    const scope = { kind: 'group' as const, id: 'group-with-draft' }
    const link = { title: 'Ticket', url: 'https://example.test/browse/TASK-12' }
    const draft = {
      type: 'initializeGroupInfo' as const,
      scope,
      description: 'Draft',
      links: [link, link]
    }
    const library = await writer.mutate(draft)
    const initial = informationForScope(library, scope)
    expect(initial?.description).toBe('Draft')
    expect(initial?.links.map((entry) => scopedBookmarkPage(library, entry)?.url)).toEqual([
      link.url
    ])
    await writer.mutate({ type: 'describe', scope, description: 'Owner edit' })
    await writer.mutate({ type: 'deleteLink', scope, id: initial!.links[0].id })

    const restarted = new BookmarkLibraryStore(directory)
    await restarted.mutate(draft)
    expect(informationForScope(await restarted.read(), scope)).toMatchObject({
      description: 'Owner edit',
      links: []
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('keeps a shared Project linked to its bookmark across restarts without mixing the two workspace Groups', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'orca-bookmarks-'))
  try {
    const writer = new BookmarkLibraryStore(directory)
    const alpha = { kind: 'group' as const, id: 'alpha' }
    const beta = { kind: 'group' as const, id: 'beta' }
    const project = { kind: 'project' as const, id: 'project' }
    const repo = {
      id: 'checkout-registration',
      kind: 'git' as const,
      displayName: 'Release Fixtures',
      projectGroupId: 'alpha',
      projectGroupMemberships: [{ groupId: 'beta', scopeId: 'beta-membership', order: 0 }]
    }
    const [global] = (
      await writer.mutate({
        type: 'saveGlobal',
        page: { title: 'Shared Runbook', url: 'https://example.test/shared' },
        folderId: null
      })
    ).bookmarks
    await writer.mutate({
      type: 'saveReference',
      scope: alpha,
      bookmarkId: global.id,
      purpose: 'Group triage'
    })
    await writer.mutate({
      type: 'saveReference',
      scope: project,
      bookmarkId: global.id,
      purpose: 'Project handoff'
    })
    await writer.mutate({
      type: 'savePage',
      scope: beta,
      page: { title: 'Beta-only page', url: 'https://example.test/beta' },
      purpose: ''
    })
    await writer.mutate({ type: 'describe', scope: alpha, description: 'Alpha scheduling' })
    await writer.mutate({ type: 'describe', scope: beta, description: 'Beta scheduling' })
    await writer.mutate({ type: 'describe', scope: project, description: 'Shared delivery' })
    await writer.mutate({
      type: 'saveGlobal',
      id: global.id,
      page: { title: 'New Runbook', url: 'https://example.test/new' },
      folderId: null
    })
    const restarted = new BookmarkLibraryStore(directory)
    const beforeUnlink = await restarted.read()
    const alphaLink = informationForScope(beforeUnlink, alpha)?.links[0]
    expect(alphaLink && scopedBookmarkPage(beforeUnlink, alphaLink)).toMatchObject({
      title: 'New Runbook',
      url: 'https://example.test/new'
    })
    if (!alphaLink) {
      throw new Error('Expected shared reference')
    }
    const projectLink = informationForScope(beforeUnlink, project)?.links[0]
    if (!projectLink) {
      throw new Error('Expected shared Project reference')
    }
    await restarted.mutate({
      type: 'reviewLink',
      scope: project,
      id: projectLink.id,
      review: { title: 'New Runbook', url: 'https://example.test/new', purpose: 'Project handoff' }
    })
    await restarted.mutate({ type: 'deleteLink', scope: alpha, id: alphaLink.id })
    const persisted = await new BookmarkLibraryStore(directory).read()
    expect(searchGlobalBookmarks(persisted, 'beta')).toEqual([])
    expect(searchGlobalBookmarks(persisted, 'new runbook').map(({ id }) => id)).toEqual([global.id])
    expect(informationForScope(persisted, alpha)?.links).toEqual([])
    const context = (membershipScopeId: string | null | undefined) =>
      workspaceBookmarkContext(
        persisted,
        workspaceBookmarkSources({
          repo,
          project: { id: project.id, displayName: repo.displayName },
          membershipScopeId,
          parentGroupId: undefined,
          groupName: (id) => ({ alpha: 'Alpha', beta: 'Beta' })[id]
        })
      )
    const primary = context(undefined)
    const secondary = context('beta-membership')
    expect(primary).toContain('Alpha scheduling')
    expect(primary).not.toContain('Beta scheduling')
    expect(secondary).toContain('Beta scheduling')
    expect(secondary).not.toContain('Alpha scheduling')
    for (const text of [primary, secondary, context(null)]) {
      expect(text).toContain('Shared delivery')
      expect(text).toContain('New Runbook')
    }
    expect(context(null)).not.toContain('scheduling')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
