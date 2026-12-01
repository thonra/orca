import { useRef, useState } from 'react'
import { useBotHostHas } from '@/lib/bot-host-status'
import { BOTS_SMART_CREATE_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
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
import type { NewBotDraft } from './new-bot-draft'
import type { BotAgentSetup } from './BotAgentLaunchPicker'
import type { NewBotPicture } from './use-new-bot-picture'

export type SmartAutomationSuggestion = { id: string; text: string }

export function useNewBotSmartCreation({
  hostId,
  name,
  draft,
  setName,
  setDraft,
  templatePackages
}: {
  hostId: ExecutionHostId
  name: string
  draft: NewBotDraft
  setName: (name: string) => void
  setDraft: (draft: NewBotDraft) => void
  templatePackages: boolean
}) {
  const smart = useNewBotSmart()
  const smartTrigger = useRef<HTMLButtonElement>(null)
  const smartSupported = useBotHostHas(hostId, BOTS_SMART_CREATE_RUNTIME_CAPABILITY)
  const [beforeSmart, setBeforeSmart] = useState<{ name: string; draft: NewBotDraft } | null>(null)
  const [suggestions, setSuggestions] = useState<SmartAutomationSuggestion[]>([])
  const [soul, setSoul] = useState<string>()
  const [packageId, setPackageId] = useState<string>()
  const [smartSkills, setSmartSkills] = useState<ReadonlySet<BotTemplateSkill>>(() => new Set())
  const smartRequest = useRef<{ hostId: ExecutionHostId; params: BotCreateParams } | null>(null)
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

  const resetSmart = () => {
    smart.reset()
    setBeforeSmart(null)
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

  const applySmart = ({
    name: draftedName,
    purpose,
    watches,
    does,
    reports,
    automations
  }: BotSmartProposal) => {
    setBeforeSmart((previous) => previous ?? { name, draft })
    setName(draftedName)
    setDraft({ purpose, watches, does, reports })
    setSuggestions((automations ?? []).map((text) => ({ id: createNonSecureContextUuid(), text })))
  }

  const smartUnavailable = Boolean(
    beforeSmart && (!smartSupported || (smartTemplate && !smartPackage))
  )
  const smartInvalid = Boolean(
    beforeSmart && (!smartProposal || (soul !== undefined && !soul.trim()))
  )

  const start = (setup: BotAgentSetup, { avatar, avatarColor, avatarOutfit }: NewBotPicture) => {
    if (!smartRequest.current && smartProposal) {
      smartRequest.current = {
        hostId,
        params: {
          ...proposalCreateParams(smartProposal, setup.agent, {
            templatePackages,
            skills: [...smartSkills]
          }),
          ...setup,
          avatar,
          avatarColor,
          avatarOutfit,
          smart: { requestId: createNonSecureContextUuid(), soul }
        }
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
    proposal: smartProposal,
    start,
    retrying: retryingSmart,
    failed: () => setRetryingSmart(Boolean(smartRequest.current)),
    unsupported: smartUnavailable,
    invalid: smartInvalid,
    reset: resetSmart,
    panel: {
      smart,
      onApply: applySmart,
      onHide: hideSmart,
      onDiscard: discardSmart,
      currentDraft: { ...draft, name, automations }
    },
    review: {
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
      soul: soul ?? (smartProposal ? proposalSoul(trimmedName, smartProposal) : ''),
      soulEdited: soul !== undefined,
      onSoulChange: (next: string | undefined) => {
        smart.edited()
        setSoul(next)
      }
    }
  }
}
