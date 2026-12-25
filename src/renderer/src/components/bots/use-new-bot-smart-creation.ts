import type { BotAgent } from '../../../../shared/bot-types'
import { SMART_SKILLS_RESELECT } from '../../../../shared/bots/bot-smart-skills'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { useSmartBotSkills, type SmartBotDraftSkills } from './use-smart-bot-skills'
import { useRef, useState } from 'react'
import { useBotHostHas } from '@/lib/bot-host-status'
import { pairedBotHostStatus } from '@/lib/bot-host-capability'
import { botHostTarget } from '@/lib/bot-hosts'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import type { createBot } from '@/lib/bot-catalog'
import { captureBotReadAuthority } from './bot-read-authority'
import {
  BOTS_SMART_CREATE_RUNTIME_CAPABILITY,
  BOTS_SMART_SKILLS_RUNTIME_CAPABILITY,
  BOTS_TEMPLATES_RUNTIME_CAPABILITY
} from '../../../../shared/bot-runtime-capabilities'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import {
  proposalCreateParams,
  proposalSoul,
  type BotProposal
} from '../../../../shared/bots/bot-proposal'
import type { BotSmartProposal } from '../../../../shared/bots/bot-smart-draft'
import { botTemplate, type BotTemplateSkill } from '../../../../shared/bots/bot-templates'
import type { BotCreateParams } from '../../../../shared/rpc-contract/bots-params'
import { useNewBotSmart } from './use-new-bot-smart'
import type { NewBotDraft } from './create/new-bot-draft'
import type { BotAgentSetup } from './BotAgentLaunchPicker'
import type { NewBotPicture } from './avatars/use-new-bot-picture'
import type { BotProjectGroupRef } from '../../../../shared/bots/bot-project-groups'
import { botProjectGroupScope } from '@/lib/bot-project-group-scope'

type SmartCreateRequest = {
  hostId: ExecutionHostId
  projectGroup: BotProjectGroupRef | null
  params: BotCreateParams
  options: Parameters<typeof createBot>[2]
}

export type SmartAutomationSuggestion = { id: string; text: string }

export function useNewBotSmartCreation({
  hostId,
  runtimeAgent,
  name,
  draft,
  setName,
  setDraft,
  templatePackages
}: {
  hostId: ExecutionHostId
  runtimeAgent: BotAgent
  name: string
  draft: NewBotDraft
  setName: (name: string) => void
  setDraft: (draft: NewBotDraft) => void
  templatePackages: boolean
}) {
  const smart = useNewBotSmart()
  const skills = useSmartBotSkills(hostId, runtimeAgent, smart.edited)
  const smartTrigger = useRef<HTMLButtonElement>(null)
  const smartSupported = useBotHostHas(hostId, BOTS_SMART_CREATE_RUNTIME_CAPABILITY)
  const [beforeSmart, setBeforeSmart] = useState<{ name: string; draft: NewBotDraft } | null>(null)
  const [draftedName, setDraftedName] = useState<string>()
  const [suggestions, setSuggestions] = useState<SmartAutomationSuggestion[]>([])
  const [soul, setSoul] = useState<string>()
  const [packageId, setPackageId] = useState<string>()
  const [smartSkills, setSmartSkills] = useState<ReadonlySet<BotTemplateSkill>>(() => new Set())
  const smartRequest = useRef<SmartCreateRequest | null>(null)
  const [retryingSmart, setRetryingSmart] = useState(false)
  const smartTemplate = botTemplate(packageId) ?? undefined
  const trimmedName = name.trim()
  const smartPackage = templatePackages ? smartTemplate : undefined
  const automations = suggestions.map(({ text }) => text.trim()).filter(Boolean)
  const smartProposal: BotProposal | null =
    beforeSmart && draft.purpose.trim()
      ? {
          name: trimmedName,
          purpose: draft.purpose.trim(),
          watches: draft.watches?.trim() || undefined,
          does: draft.does?.trim() || undefined,
          reports: draft.reports?.trim() || undefined,
          automations,
          templateId: smartPackage?.id
        }
      : null

  const reviewedSoul = soul ?? (smartProposal ? proposalSoul(trimmedName, smartProposal) : '')

  const resetSmart = () => {
    smart.reset()
    skills.reset()
    setBeforeSmart(null)
    setDraftedName(undefined)
    setSuggestions([])
    setSoul(undefined)
    setPackageId(undefined)
    setSmartSkills(new Set())
    smartRequest.current = null
    setRetryingSmart(false)
  }

  const hideSmart = () => {
    smart.changeOpen(false)
    smartTrigger.current?.focus()
  }

  const discardSmart = () => {
    if (beforeSmart) {
      setName(beforeSmart.name)
      setDraft(beforeSmart.draft)
    }
    resetSmart()
    smartTrigger.current?.focus()
  }

  const applySmart = (
    {
      name: nextName,
      purpose,
      watches,
      does,
      reports,
      automations,
      skillRecommendations
    }: BotSmartProposal,
    draftSkills: SmartBotDraftSkills
  ) => {
    skills.apply(skillRecommendations ?? [], draftSkills)
    setBeforeSmart((previous) => previous ?? { name, draft })
    setName(nextName)
    setDraftedName(nextName)
    setDraft({ purpose, watches, does, reports })
    setSuggestions((automations ?? []).map((text) => ({ id: createNonSecureContextUuid(), text })))
  }

  const smartUnavailable = Boolean(
    beforeSmart && (!smartSupported || (smartTemplate && !smartPackage))
  )
  const smartInvalid = Boolean(
    beforeSmart && (!smartProposal || (soul !== undefined && !soul.trim()))
  )

  const start = (
    setup: BotAgentSetup,
    { avatar, avatarColor, avatarOutfit }: NewBotPicture,
    projectGroup: BotProjectGroupRef | null
  ) => {
    if (!smartRequest.current && smartProposal) {
      const params: BotCreateParams = {
        ...proposalCreateParams(smartProposal, setup.agent, {
          templatePackages,
          skills: [...smartSkills]
        }),
        ...setup,
        projectGroupScope: botProjectGroupScope(hostId, projectGroup),
        avatar,
        avatarColor,
        avatarOutfit,
        smart: {
          requestId: createNonSecureContextUuid(),
          soul: reviewedSoul,
          ...(skills.refs.length ? { skills: skills.refs } : {})
        }
      }
      smartRequest.current = {
        hostId,
        projectGroup,
        params,
        options: smartCreateOptions(hostId, params)
      }
    }
    return smartRequest.current
  }

  const updateSkill = (skill: BotTemplateSkill, on: boolean) =>
    setSmartSkills((previous) => {
      const next = new Set(previous)
      if (on) {
        next.add(skill)
      } else {
        next.delete(skill)
      }
      return next
    })

  return {
    conversation: smart,
    triggerProps: {
      open: smart.open,
      setTrigger: (node: HTMLButtonElement | null) => {
        smartTrigger.current = node
      },
      toggle: () => (smart.open ? hideSmart() : smart.changeOpen(true))
    },
    active: Boolean(beforeSmart),
    unsaved:
      Boolean(beforeSmart) ||
      smart.pending ||
      Boolean(smart.source.trim()) ||
      smart.messages.length > 0,
    namedBySmart: draftedName !== undefined && trimmedName === draftedName.trim(),
    proposal: smartProposal,
    start,
    retrying: retryingSmart,
    failed: (error: unknown) => {
      const prefix = `${SMART_SKILLS_RESELECT}: `
      if (
        error instanceof RuntimeRpcCallError &&
        error.code === 'invalid_argument' &&
        error.message.startsWith(prefix)
      ) {
        skills.refuse(error.message.slice(prefix.length).split(', '))
        smartRequest.current = null
        setRetryingSmart(false)
        return true
      }
      if (smartRequest.current && refusedBeforeCreation(error, smartRequest.current)) {
        smartRequest.current = null
      }
      setRetryingSmart(Boolean(smartRequest.current))
      return false
    },
    unsupported: smartUnavailable,
    invalid: smartInvalid,
    reset: resetSmart,
    panel: {
      smart,
      hostId,
      onApply: applySmart,
      prepareSkills: skills.prepare,
      onHide: hideSmart,
      onDiscard: discardSmart,
      currentDraft: { ...draft, name, automations }
    },
    review: {
      skillReview: skills.review,
      suggestions,
      onSuggestionChange: (id: string, text: string) => {
        smart.edited()
        setSuggestions((previous) =>
          previous.map((entry) => (entry.id === id ? { id, text } : entry))
        )
      },
      template: smartTemplate,
      packages: templatePackages,
      onTemplateChange: (id: string | undefined) => {
        setPackageId(id)
        setSmartSkills(new Set())
      },
      kept: smartSkills,
      onKeptChange: updateSkill,
      soul: reviewedSoul,
      soulEdited: soul !== undefined,
      onSoulChange: (next: string | undefined) => {
        smart.edited()
        setSoul(next)
      }
    }
  }
}

/** Whether no bot was made, so the form can change. After a timeout, a lost connection or a failure
 *  past saving the bot, only a retry of the same request finishes that bot instead of making a second. */
function refusedBeforeCreation(error: unknown, { params }: SmartCreateRequest): boolean {
  return (
    error instanceof RuntimeRpcCallError &&
    (error.message === 'bot_name_taken' ||
      // A template's schedules can be refused after the bot is saved.
      (error.code === 'invalid_argument' && !params.fromTemplate))
  )
}

function smartCreateOptions(
  hostId: ExecutionHostId,
  params: BotCreateParams
): SmartCreateRequest['options'] {
  const authority = captureBotReadAuthority(botHostTarget(hostId))
  if (authority.kind === 'local') {
    return
  }
  const verified = pairedBotHostStatus(hostId, readRuntimeStatuses())
  if (authority.kind !== 'environment' || !verified) {
    throw new Error('runtime_unavailable')
  }
  return {
    expectedEnvironmentPairingRevision: authority.pairingRevision,
    expectedEnvironmentRuntimeId: verified.runtimeId,
    paramsForStatus: (status) => {
      if (
        !status?.capabilities?.includes(BOTS_SMART_CREATE_RUNTIME_CAPABILITY) ||
        (params.fromTemplate && !status.capabilities.includes(BOTS_TEMPLATES_RUNTIME_CAPABILITY)) ||
        (params.smart?.skills?.length &&
          !status.capabilities.includes(BOTS_SMART_SKILLS_RUNTIME_CAPABILITY))
      ) {
        throw new Error('runtime_unavailable')
      }
      return params
    }
  }
}
