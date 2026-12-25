import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { randomUUID } from 'node:crypto'
import type { z } from 'zod'
import {
  botGroupRoomMembers,
  type BotGroup,
  type BotGroupCreate,
  type BotGroupMember,
  type BotGroupUpdate
} from '../../shared/bots/bot-group'
import type { Bot } from '../../shared/bot-types'
import type { BotGroupProjectPlacement } from '../../shared/bots/bot-group-command-schemas'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { assertBotTeamTarget } from './bot-team-target'
import { newBotGroupSeatPermissions } from './bot-home-permission-sync'
import type { BotGroupRuntime } from './bot-group-runtime'
import * as remote from './bot-group-remote'
import { publishMembershipRevocation } from './bot-group-membership-revocation'
import { startMembers, closeSessions } from './bot-group-member-sessions'
import { removeBotGroupHome } from './bot-home-workspace'
import { retireMembers } from './bot-group-member-retirement'

/** The bots behind these ids, refusing duplicates and bots this host cannot run in a room. */
export function requireGroupBots(groups: BotGroupRuntime, ids: readonly string[]): Bot[] {
  groups.runtime.bots.assertEnabled()
  if (new Set(ids).size !== ids.length) {
    throw new BotFailureError('groupBotTwice')
  }
  return ids.map((id) => {
    const bot = groups.runtime.bots.list().find((bot) => bot.id === id)
    if (!bot) {
      throw new BotFailureError('groupBotGone')
    }
    if (bot.hostId !== 'local') {
      throw new BotFailureError('groupLocalOnly')
    }
    return bot
  })
}

function assertProjectPlacement(
  groups: BotGroupRuntime,
  placement?: BotGroupProjectPlacement
): void {
  if (!placement) {
    return
  }
  if (groups.runtime.getRuntimeId() !== placement.runtimeId) {
    throw new InvalidArgumentError(
      'The group’s computer changed. Reopen the editor to choose a project group.'
    )
  }
  if (placement.target) {
    assertBotTeamTarget(
      groups.runtime,
      placement.target,
      'The selected project group changed or is unavailable. Choose a project group again.'
    )
  }
}

export async function createBotGroup(
  groups: BotGroupRuntime,
  input: z.infer<typeof BotGroupCreate>,
  deployment?: {
    id: string
    projectGroupId: string
    presetDeployment: NonNullable<BotGroup['presetDeployment']>
    assertCurrent: () => void
  }
): Promise<BotGroup> {
  const bots = requireGroupBots(groups, input.botIds)
  assertProjectPlacement(groups, input.projectGroup)
  const remoteMembers = await remote.resolveNewGroupRemoteMembers(groups, bots, input)
  const id = deployment?.id ?? randomUUID()
  deployment?.assertCurrent()
  const permissions = newBotGroupSeatPermissions(groups.runtime)
  const members = await startMembers(groups, bots, permissions, deployment?.id)
  let home: Awaited<ReturnType<typeof groups.runtime.bots.createGroupHome>> | null = null
  let group: BotGroup
  try {
    deployment?.assertCurrent()
    assertProjectPlacement(groups, input.projectGroup)
    home = await groups.runtime.bots.createGroupHome(
      input.name,
      bots[0].agent,
      deployment ? { folder: `group-team-${id.toLowerCase()}`, folderWorkspaceId: id } : undefined
    )
    group = {
      id,
      name: input.name,
      hostId: 'local',
      projectGroupId: deployment?.projectGroupId ?? input.projectGroup?.target?.id,
      ...(deployment && { presetDeployment: deployment.presetDeployment }),
      revision: 1,
      ...home,
      members,
      ...(remoteMembers.length > 0 ? { remoteMembers } : {}),
      replyMode: { kind: 'bot', botId: bots[0].id },
      createdAt: Date.now()
    }
    deployment?.assertCurrent()
    assertProjectPlacement(groups, input.projectGroup)
    groups.store.put(group)
  } catch (error) {
    if (!deployment) {
      await closeSessions(groups, members)
      if (home) {
        await removeBotGroupHome(groups.runtime, home).catch(() => undefined)
      }
    }
    throw error
  }
  permissions.save()
  groups.trackHomeFolderId?.(group.folderWorkspaceId)
  groups.changed()
  return group
}

export async function updateBotGroup(
  groups: BotGroupRuntime,
  input: z.infer<typeof BotGroupUpdate>
): Promise<BotGroup> {
  const computers = await remote.checkRemoteComputers(groups, input)
  return runKeyedSerializedOperation(groups.queues, input.groupId, async () => {
    const previous = groups.store.get(input.groupId)
    if (previous.revision !== input.revision) {
      throw new BotFailureError('groupChanged')
    }
    const assertPlacement = () => assertProjectPlacement(groups, input.projectGroup)
    assertPlacement()
    const changes = {
      name: input.name ?? previous.name,
      projectGroupId: input.projectGroup ? input.projectGroup.target?.id : previous.projectGroupId
    }
    if (
      input.projectGroup &&
      input.botIds === undefined &&
      input.remoteBots === undefined &&
      input.replyMode === undefined
    ) {
      groups.runtime.bots.assertEnabled()
      const group = { ...previous, ...changes, revision: previous.revision + 1 }
      groups.store.put(group)
      groups.changed()
      return group
    }
    const botIds = input.botIds ?? previous.members.map(({ botId }) => botId)
    const bots = requireGroupBots(groups, botIds)
    const remoteMembers = remote.resolveRemoteMembers(groups, bots, input, previous, computers)
    const joiningBots = bots.filter(
      (bot) => !previous.members.some((member) => member.botId === bot.id)
    )
    // A bot that joins gets a session in every room, as each room's members do.
    const joining: BotGroupMember[][] = []
    const permissions = newBotGroupSeatPermissions(groups.runtime)
    try {
      if (joiningBots.length > 0) {
        for (const _room of botGroupRoomMembers(previous)) {
          joining.push(await startMembers(groups, joiningBots, permissions))
        }
      }
      const roster = (room: readonly BotGroupMember[], fresh: readonly BotGroupMember[]) =>
        bots.flatMap(
          (bot) =>
            room.find((member) => member.botId === bot.id) ??
            fresh.find((member) => member.botId === bot.id) ??
            []
        )
      const replyMode = input.replyMode ?? previous.replyMode
      if (
        replyMode.kind === 'bot' &&
        input.replyMode &&
        !bots.some((bot) => bot.id === replyMode.botId)
      ) {
        // A remote member answers when mentioned or in "all"; the default stays on this computer.
        throw new BotFailureError('groupReplierGone')
      }
      const next: BotGroup = {
        ...previous,
        ...changes,
        members: roster(previous.members, joining[0] ?? []),
        remoteMembers: remoteMembers.length > 0 ? remoteMembers : undefined,
        ...(previous.threads && {
          threads: previous.threads.map((thread, index) => ({
            ...thread,
            members: roster(thread.members, joining[index + 1] ?? [])
          }))
        }),
        replyMode
      }
      return await retireMembers(groups, next, permissions, assertPlacement)
    } catch (error) {
      await closeSessions(groups, joining.flat())
      throw error
    }
  })
}

/** A deleted bot leaves every room as a membership removal would. */
export async function removeBotFromGroups(groups: BotGroupRuntime, botId: string): Promise<void> {
  const staying = (member: BotGroupMember) => member.botId !== botId
  for (const { id } of groups.store.list({ strict: true })) {
    await runKeyedSerializedOperation(groups.queues, id, async () => {
      const previous = groups.store.get(id)
      if (!previous.members.every(staying)) {
        await retireMembers(groups, {
          ...previous,
          members: previous.members.filter(staying),
          ...(previous.threads && {
            threads: previous.threads.map((thread) => ({
              ...thread,
              members: thread.members.filter(staying)
            }))
          })
        })
      }
    })
  }
}

/** Another room in the group: every current member on a fresh session, as a new chat starts. */
export function createBotGroupThread(
  groups: BotGroupRuntime,
  groupId: string
): Promise<{ group: BotGroup; threadId: string }> {
  return runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const previous = groups.store.get(groupId)
    if (previous.members.length === 0) {
      throw new BotFailureError('groupEmptyBeforeThread')
    }
    const bots = requireGroupBots(
      groups,
      previous.members.map((member) => member.botId)
    )
    const permissions = newBotGroupSeatPermissions(groups.runtime)
    const members = await startMembers(groups, bots, permissions)
    const threadId = `bot-group-thread-${randomUUID()}`
    const group: BotGroup = {
      ...previous,
      threads: [...(previous.threads ?? []), { id: threadId, createdAt: Date.now(), members }]
    }
    try {
      groups.store.put(group)
    } catch (error) {
      await closeSessions(groups, members)
      throw error
    }
    permissions.save()
    groups.changed()
    return { group, threadId }
  })
}

/** Removes the room's rows first, so no queued turn is admitted while its sessions close. */
export function deleteBotGroup(groups: BotGroupRuntime, groupId: string): Promise<void> {
  return runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const group = groups.store.get(groupId)
    groups.store.deleteGroup(groupId)
    groups.untrackHomeFolderId?.(group.folderWorkspaceId)
    publishMembershipRevocation(botGroupRoomMembers(group).flat())
    groups.changed()
    await closeSessions(groups, botGroupRoomMembers(group).flat())
    await removeBotGroupHome(groups.runtime, group)
  })
}
