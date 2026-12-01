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
import { defineMethod, type RpcContext } from '../core'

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
    name: 'bots.teams.status',
    permission: 'workspace',
    params: BotTeamDeploymentIdSchema,
    handler: async ({ id }, context) => {
      assertTeamOwner(context)
      return { accepted: await hasBotTeamDeployment(context.runtime, id) }
    }
  }),
  defineMethod({
    name: 'bots.teams.review',
    permission: 'workspace',
    params: BotTeamDraftSchema,
    handler: (draft, context) => {
      assertTeamOwner(context)
      return reviewBotTeam(context.runtime, draft)
    }
  }),
  defineMethod({
    name: 'bots.teams.deploy',
    permission: 'workspace',
    params: BotTeamDeploySchema,
    handler: (submission, context) => {
      assertTeamOwner(context)
      return deployBotTeam(context.runtime, submission)
    }
  }),
  defineMethod({
    name: 'bots.teams.resume',
    permission: 'workspace',
    params: BotTeamDeploymentIdSchema,
    handler: (submission, context) => {
      assertTeamOwner(context)
      return deployBotTeam(context.runtime, submission)
    }
  })
] as const
