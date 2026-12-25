import { afterEach, describe, expect, it, vi } from 'vitest'
import { botTaskReference } from '../../../../../bots/bot-task-workspace-reference'
import { dispatchBotTaskWorkspace, previewBotTaskWorkspace } from './bot-task-workspace-routing'
import {
  child,
  folder,
  ISSUE,
  request,
  routingFixture
} from './bot-task-workspace-routing.test-fixture'

vi.mock('../../bots-items-caller', () => ({
  itemsWriter: () => ({ bot: { id: 'bot-1', routeWorkersByTaskWorkspace: true } })
}))

const OLD_WORK = 'id:delivery::/worktrees/old-work'
const CREATED = 'id:delivery::/worktrees/created'

let close: (() => void) | undefined
afterEach(() => {
  close?.()
  close = undefined
})

function fixture(...args: Parameters<typeof routingFixture>) {
  const created = routingFixture(...args)
  close = created.close
  return created
}

function linkedChild(name: string) {
  return { ...child(name), linkedItems: [botTaskReference(ISSUE).attachment] }
}

function repoRequest(delivery = 'implementation') {
  const params = request('repo')
  return { ...params, taskWorkspace: { ...params.taskWorkspace, delivery } }
}

describe('worktree reuse in bot task routing', () => {
  it('creates a worktree instead of taking a child nothing ties to the task', async () => {
    const { context, start } = fixture([folder], [child('old-work')])
    const home = context('home')
    const preview = await previewBotTaskWorkspace(repoRequest(), home)
    expect(preview).toMatchObject({
      action: 'start',
      workspace: { kind: 'new-child', repoId: 'delivery', parent: 'folder:story' }
    })
    expect(preview.reason).toContain(OLD_WORK)
    await dispatchBotTaskWorkspace(repoRequest(), home, start)
    expect(start.mock.calls[0]![0]).toMatchObject({ worktree: 'new-child', repo: 'id:delivery' })
    await expect(previewBotTaskWorkspace(repoRequest(), home)).resolves.toMatchObject({
      action: 'continue',
      workspace: { kind: 'worktree', selector: CREATED }
    })
  })

  it('reuses a child linked to the task or used by an earlier delivery for it', async () => {
    const linked = fixture([folder], [child('old-work'), linkedChild('linked')])
    await expect(
      previewBotTaskWorkspace(repoRequest(), linked.context('home'))
    ).resolves.toMatchObject({
      workspace: { kind: 'worktree', selector: 'id:delivery::/worktrees/linked' }
    })
    linked.close()

    const { context, start, addItem } = fixture([folder], [child('old-work'), child('idle')])
    const home = context('home')
    const item = addItem(null)
    const sibling = addItem(null)
    const forItem = (uid: string, delivery: string) => ({
      ...repoRequest(delivery),
      origin: `bot-item:${uid}`,
      repo: 'id:delivery',
      taskWorkspace: { ...repoRequest(delivery).taskWorkspace, folder: 'folder:story' }
    })
    await dispatchBotTaskWorkspace(
      { ...forItem(item.uid, 'implementation'), worktree: OLD_WORK },
      home,
      start
    )
    await expect(previewBotTaskWorkspace(forItem(item.uid, 'review'), home)).resolves.toMatchObject(
      {
        action: 'start',
        workspace: { kind: 'worktree', selector: OLD_WORK }
      }
    )
    const forSibling = await previewBotTaskWorkspace(forItem(sibling.uid, 'review'), home)
    expect(forSibling.workspace.kind).toBe('new-child')
    expect(forSibling.reason).toContain('id:delivery::/worktrees/idle')
    expect(forSibling.reason).not.toContain(OLD_WORK)
  })

  it('creates a requested new child beside a reusable one and keeps each delivery in its worktree', async () => {
    const { context, start } = fixture([folder], [linkedChild('linked')])
    const home = context('home')
    const reused = repoRequest()
    const separate = { ...repoRequest('separate'), worktree: 'new-child', name: 'separate-fix' }
    await dispatchBotTaskWorkspace(reused, home, start)
    await expect(dispatchBotTaskWorkspace(separate, home, start)).resolves.toMatchObject({
      taskWorkspacePlan: { action: 'start', workspace: { kind: 'new-child' } }
    })
    expect(start.mock.calls[1]![0]).toMatchObject({
      worktree: 'new-child',
      repo: 'id:delivery',
      name: 'separate-fix',
      taskParentFolder: 'folder:story'
    })
    const { dispatchId } = await start.mock.results[1]!.value
    for (const worktree of ['new-child', undefined, CREATED]) {
      await expect(
        dispatchBotTaskWorkspace({ ...separate, worktree }, home, start)
      ).resolves.toMatchObject({
        dispatchId,
        taskWorkspacePlan: { action: 'continue', workspace: { selector: CREATED } }
      })
    }
    expect(start).toHaveBeenCalledTimes(2)

    await expect(
      previewBotTaskWorkspace({ ...reused, worktree: 'new-child' }, home)
    ).rejects.toThrow(/already uses id:delivery::\/worktrees\/linked.*--delivery/)
    await expect(previewBotTaskWorkspace(repoRequest('review'), home)).rejects.toThrow(
      /Multiple child worktrees.*--worktree new-child/
    )
  })

  it('continues an automatically created delivery retried with new-child', async () => {
    const { context, start } = fixture()
    const home = context('home')
    await dispatchBotTaskWorkspace(repoRequest(), home, start)
    await expect(
      dispatchBotTaskWorkspace({ ...repoRequest(), worktree: 'new-child' }, home, start)
    ).resolves.toMatchObject({
      taskWorkspacePlan: { action: 'continue', workspace: { selector: CREATED } }
    })
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('keeps a hidden project out of an unnamed new-child request', async () => {
    const { context, repos } = fixture()
    repos[1]!.hiddenAt = 1
    const params = { ...repoRequest(), worktree: 'new-child' }
    await expect(previewBotTaskWorkspace(params, context('home'))).rejects.toThrow(
      /no eligible Git repo/i
    )
    await expect(
      previewBotTaskWorkspace({ ...params, repo: 'id:delivery' }, context('home'))
    ).resolves.toMatchObject({ workspace: { kind: 'new-child', repoId: 'delivery' } })
  })

  it('refuses creation options on a reused workspace with a choice that works', async () => {
    const { context, start } = fixture([folder], [linkedChild('linked')])
    const home = context('home')
    const named = { ...repoRequest(), name: 'separate-fix', baseBranch: 'main' }
    for (const attempt of [
      () => previewBotTaskWorkspace(named, home),
      () => dispatchBotTaskWorkspace(named, home, start)
    ]) {
      await expect(attempt()).rejects.toThrow(
        /--name, --base-branch.*worktrees\/linked.*--worktree new-child/
      )
    }
    expect(start).not.toHaveBeenCalled()
    await expect(
      previewBotTaskWorkspace({ ...named, worktree: 'new-child' }, home)
    ).resolves.toMatchObject({ workspace: { kind: 'new-child' } })
    await expect(
      previewBotTaskWorkspace({ ...request('folder'), name: 'separate-fix' }, home)
    ).rejects.toThrow(/--name.*--task-scope repo/)
    await expect(
      previewBotTaskWorkspace({ ...repoRequest(), worktree: 'new-top-level' }, home)
    ).rejects.toThrow(/--worktree new-child/)
  })
})
