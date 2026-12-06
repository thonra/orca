import {
  BotTeamDeploySchema,
  BotTeamDeploymentIdSchema,
  BotTeamDraftSchema
} from '../../../../shared/bots/bot-team-deployment'
import {
  deployBotTeam,
  hasBotTeamDeployment,
  reviewBotTeam
} from '../../../bots/bot-team-deployment'
import {
  reviewTeamRecovery,
  stopTeamDeployment,
  teamRecoveryDetails
} from '../../../bots/bot-team-deployment-recovery'
import {
  BotTeamRecoveryConfirmationSchema,
  BotTeamRecoverySelectionSchema
} from '../../../../shared/bots/bot-team-deployment-recovery'
import { defineMethod, type RpcContext } from '../core'
import {
  BotTeamGroupSnapshotSchema,
  RestoreBotTeamPresetSchema,
  SaveBotTeamPresetSchema
} from '../../../../shared/bots/bot-team-library'
import {
  changeBotTeamPreset,
  listBotTeamPresets,
  snapshotBotGroup,
  snapshotBotGroupWithSources
} from '../../../bots/bot-team-library'
import {
  BotTeamAssetCaptureSchema,
  BotTeamAssetSourceSchema
} from '../../../../shared/bots/bot-team-assets'
import {
  captureBotTeamAsset,
  captureTeamPresentation,
  listBotTeamAssetSource
} from '../../../bots/bot-team-asset-source'

function assertTeamOwner(context: RpcContext): void {
  if (
    context.caller?.kind !== 'desktop' ||
    context.plugin ||
    (context.callerScope && context.callerScope.kind !== 'owner')
  ) {
    throw new Error('Use this computer’s Orca desktop to review or deploy a preset team.')
  }
}

export const BOT_TEAM_DEPLOYMENT_METHODS = [
  defineMethod({
    name: 'bots.teams.presets.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, context) => {
      assertTeamOwner(context)
      return listBotTeamPresets(context.runtime.requireStore())
    }
  }),
  defineMethod({
    name: 'bots.teams.presets.save',
    permission: 'workspace',
    share: 'not-shared',
    params: SaveBotTeamPresetSchema,
    handler: (preset, context) => {
      assertTeamOwner(context)
      return changeBotTeamPreset(context.runtime.requireStore(), preset)
    }
  }),
  defineMethod({
    name: 'bots.teams.presets.restore',
    permission: 'workspace',
    share: 'not-shared',
    params: RestoreBotTeamPresetSchema,
    handler: (preset, context) => {
      assertTeamOwner(context)
      return changeBotTeamPreset(context.runtime.requireStore(), preset)
    }
  }),
  defineMethod({
    name: 'bots.teams.presets.snapshot',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamGroupSnapshotSchema,
    handler: ({ groupId }, context) => {
      assertTeamOwner(context)
      context.runtime.bots.assertEnabled()
      return snapshotBotGroup(context.runtime, groupId)
    }
  }),
  defineMethod({
    name: 'bots.teams.presets.snapshotWithSources',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamGroupSnapshotSchema,
    handler: ({ groupId }, context) => {
      assertTeamOwner(context)
      context.runtime.bots.assertEnabled()
      return snapshotBotGroupWithSources(context.runtime, groupId)
    }
  }),
  defineMethod({
    name: 'bots.teams.presets.assetSources',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamAssetSourceSchema,
    handler: (params, context) => {
      assertTeamOwner(context)
      context.runtime.bots.assertEnabled()
      return listBotTeamAssetSource(context.runtime, params)
    }
  }),
  defineMethod({
    name: 'bots.teams.presets.captureAsset',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamAssetCaptureSchema,
    handler: (params, context) => {
      assertTeamOwner(context)
      context.runtime.bots.assertEnabled()
      return captureBotTeamAsset(context.runtime, params)
    }
  }),
  defineMethod({
    name: 'bots.teams.presets.capturePresentation',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamAssetSourceSchema,
    handler: (params, context) => {
      assertTeamOwner(context)
      context.runtime.bots.assertEnabled()
      return captureTeamPresentation(context.runtime, params)
    }
  }),
  defineMethod({
    name: 'bots.teams.status',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamDeploymentIdSchema,
    handler: async ({ id }, context) => {
      assertTeamOwner(context)
      return { accepted: await hasBotTeamDeployment(context.runtime, id) }
    }
  }),
  defineMethod({
    name: 'bots.teams.review',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamDraftSchema,
    handler: (draft, context) => {
      assertTeamOwner(context)
      return reviewBotTeam(context.runtime, draft)
    }
  }),
  defineMethod({
    name: 'bots.teams.deploy',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamDeploySchema,
    handler: (submission, context) => {
      assertTeamOwner(context)
      return deployBotTeam(context.runtime, submission)
    }
  }),
  defineMethod({
    name: 'bots.teams.resume',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamDeploymentIdSchema,
    handler: (submission, context) => {
      assertTeamOwner(context)
      return deployBotTeam(context.runtime, submission)
    }
  }),
  defineMethod({
    name: 'bots.teams.recovery.details',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamDeploymentIdSchema,
    handler: ({ id }, context) => {
      assertTeamOwner(context)
      return teamRecoveryDetails(context.runtime, id)
    }
  }),
  defineMethod({
    name: 'bots.teams.recovery.review',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamRecoverySelectionSchema,
    handler: (selection, context) => {
      assertTeamOwner(context)
      return reviewTeamRecovery(context.runtime, selection)
    }
  }),
  defineMethod({
    name: 'bots.teams.recovery.resume',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamRecoveryConfirmationSchema,
    handler: (confirmation, context) => {
      assertTeamOwner(context)
      return deployBotTeam(context.runtime, { id: confirmation.id }, confirmation)
    }
  }),
  defineMethod({
    name: 'bots.teams.recovery.stop',
    permission: 'workspace',
    share: 'not-shared',
    params: BotTeamDeploymentIdSchema,
    handler: ({ id }, context) => {
      assertTeamOwner(context)
      return stopTeamDeployment(context.runtime, id)
    }
  })
] as const
