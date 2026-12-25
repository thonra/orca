// Project Info is saved under the project's ID, and that ID changes when a repository gains or changes its remote.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Repo } from '../../shared/repository/repo-types'
import type {
  BookmarkInformation,
  BookmarkScope
} from '../../shared/project/bookmarks/bookmark-contract'
import { projectHostSetupProjectionFromRepos } from '../../shared/project/host-setup/project-host-setup-projection'
import { informationForScope } from '../../shared/project/bookmarks/bookmark-information'
import {
  bookmarkProjectIdentities,
  earlierBookmarkDescriptions
} from '../../shared/project/bookmarks/bookmark-project-succession'
import { BookmarkLibraryStore } from './bookmark-library'

let directory: string
let store: BookmarkLibraryStore
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'orca-bookmark-succession-'))
  store = new BookmarkLibraryStore(directory)
})
afterEach(() => rmSync(directory, { recursive: true, force: true }))

function repo(id: string, remote?: string): Repo {
  return {
    id,
    path: `/fixtures/${id}`,
    displayName: id,
    badgeColor: '#000',
    addedAt: 1,
    ...(remote
      ? {
          gitRemoteIdentity: {
            canonicalKey: remote,
            remoteName: 'origin',
            remoteUrl: `https://${remote}.git`
          }
        }
      : {})
  }
}

const identities = (repos: Repo[]) =>
  bookmarkProjectIdentities(projectHostSetupProjectionFromRepos(repos).projects, repos)
const follow = (...repos: Repo[]) =>
  store.mutate({ type: 'followProjects', projects: identities(repos) })
const project = (id: string): BookmarkScope => ({ kind: 'project', id })
const page = (name: string) => ({ title: name, url: `https://docs.example.com/${name}` })
const save = (scope: BookmarkScope, name: string, purpose = '') =>
  store.mutate({ type: 'savePage', scope, page: page(name), purpose })
const describeProject = (scope: BookmarkScope, description: string) =>
  store.mutate({ type: 'describe', scope, description })
const titles = async (id: string) =>
  informationForScope(await store.read(), project(id))?.links.map((link) =>
    link.kind === 'page' ? link.title : link.bookmarkId
  )

it('brings Project Info along when a local repository gets a remote, also for info already left behind', async () => {
  await describeProject(project('repo:garden'), 'Watering schedules')
  await save(project('repo:garden'), 'runbook')
  await store.mutate({
    type: 'saveSlack',
    scope: project('repo:garden'),
    entry: { title: 'garden', channel: 'C0123456789', purpose: '' }
  })

  await follow(repo('garden', 'git.example.com/plots/garden'))

  const reopened = await new BookmarkLibraryStore(directory).read()
  expect(reopened.information).toHaveLength(1)
  expect(reopened.information[0]).toMatchObject({
    scope: project('git:git.example.com/plots/garden'),
    description: 'Watering schedules',
    links: [{ title: 'runbook' }],
    slack: [{ title: 'garden' }]
  })
})

it('follows later remote changes, including after an older build dropped the saved checkouts', async () => {
  await save(project('git:git.example.com/plots/garden'), 'runbook')
  await follow(repo('garden', 'git.example.com/plots/garden'))
  await follow(repo('garden', 'code.example.com/plots/garden'))
  expect(await titles('git:code.example.com/plots/garden')).toEqual(['runbook'])

  const file = join(directory, 'bookmarks-v1.json')
  writeFileSync(file, readFileSync(file, 'utf8').replace(/"repoIds":\[[^\]]*\],?/g, ''))
  await follow(repo('garden', 'code.example.com/plots/garden'))
  await follow(repo('garden', 'github.com/plots/garden'))
  expect(await titles('github:plots/garden')).toEqual(['runbook'])
})

it('keeps everything when both IDs hold information', async () => {
  const before = project('repo:garden')
  const after = project('git:git.example.com/plots/garden')
  const current = repo('garden', 'git.example.com/plots/garden')
  await describeProject(before, 'Written first')
  await save(before, 'runbook')
  await save(before, 'shared', 'on call')
  await save(before, 'same')
  await describeProject(after, 'Written later')
  await save(after, 'shared', 'handoff')
  await save(after, 'same')

  const library = await follow(current)

  expect(await titles(after.id)).toEqual(['shared', 'same', 'runbook', 'shared'])
  expect(informationForScope(library, after)?.description).toBe('Written later')
  expect(earlierBookmarkDescriptions(library, identities([current]), after)).toEqual([
    { scope: before, description: 'Written first' }
  ])
  expect((await follow(current)).information).toEqual(library.information)

  await describeProject(before, '')
  expect((await follow(current)).information.map((entry) => entry.scope)).toEqual([after])
})

it('edits the chosen link when both IDs used the same global bookmark for different purposes', async () => {
  const after = project('git:git.example.com/plots/garden')
  const { bookmarks } = await store.mutate({
    type: 'saveGlobal',
    page: page('shared'),
    folderId: null
  })
  const refer = (scope: BookmarkScope, purpose: string, id?: string) =>
    store.mutate({ type: 'saveReference', scope, bookmarkId: bookmarks[0].id, purpose, id })
  await refer(after, 'handoff')
  await refer(project('repo:garden'), 'on call')
  const merged = await follow(repo('garden', 'git.example.com/plots/garden'))

  const library = await refer(after, 'pager', informationForScope(merged, after)?.links[1].id)

  expect(informationForScope(library, after)?.links.map((link) => link.purpose)).toEqual([
    'handoff',
    'pager'
  ])
})

it('joins two checkouts that turn out to be one project', async () => {
  await save(project('repo:laptop'), 'laptop notes')
  await save(project('repo:server'), 'server notes')
  await follow(
    repo('laptop', 'git.example.com/plots/garden'),
    repo('server', 'git.example.com/plots/garden')
  )
  expect(await titles('git:git.example.com/plots/garden')).toEqual(['laptop notes', 'server notes'])
})

it('leaves information alone when its project is still there, removed or on a host that is not connected', async () => {
  await save(project('git:git.example.com/plots/garden'), 'garden')
  await save(project('git:git.example.com/plots/orchard'), 'orchard')
  await save(project('repo:removed'), 'removed')
  await save({ kind: 'group', id: 'repo:garden' }, 'group')
  const garden = repo('garden', 'git.example.com/plots/garden')
  await follow(
    garden,
    repo('second checkout', 'git.example.com/plots/garden'),
    repo('orchard', 'git.example.com/plots/orchard')
  )
  const kept = (information: BookmarkInformation[]) =>
    information.map(({ scope, links }) => ({ scope, links }))
  const before = kept((await store.read()).information)

  // Garden's second checkout moved to another remote, and Orchard's host is offline.
  const { information } = await follow(garden, repo('second checkout', 'git.example.com/me/garden'))

  expect(before).toHaveLength(4)
  expect(kept(information)).toEqual(before)
})
