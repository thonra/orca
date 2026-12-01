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
import { defineMethod } from '../core'
import { assertBotGroupOwner } from './bot-groups'

export const BOT_TEAM_DEPLOYMENT_METHODS = [
  defineMethod({
    name: 'bots.teams.status',
    permission: 'workspace',
    params: BotTeamDeploymentIdSchema,
    handler: async ({ id }, context) => {
      assertBotGroupOwner(context)
      return { accepted: await hasBotTeamDeployment(context.runtime, id) }
    }
  }),
  defineMethod({
    name: 'bots.teams.review',
    permission: 'workspace',
    params: BotTeamDraftSchema,
    handler: (draft, context) => {
      assertBotGroupOwner(context)
      return reviewBotTeam(context.runtime, draft)
    }
  }),
  defineMethod({
    name: 'bots.teams.deploy',
    permission: 'workspace',
    params: BotTeamDeploySchema,
    handler: (submission, context) => {
      assertBotGroupOwner(context)
      return deployBotTeam(context.runtime, submission)
    }
  }),
  defineMethod({
    name: 'bots.teams.resume',
    permission: 'workspace',
    params: BotTeamDeploymentIdSchema,
    handler: (submission, context) => {
      assertBotGroupOwner(context)
      return deployBotTeam(context.runtime, submission)
    }
  })
] as const
