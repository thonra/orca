import { useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { callBotRpc } from '@/lib/bot-hosts'
import type { BotProjectGroupRef } from '../../../../../shared/bots/bot-project-groups'
import type {
  BotTeamDeployment,
  BotTeamDraft,
  BotTeamReview
} from '../../../../../shared/bots/bot-team-deployment'
import type { BotTeamRecoveryConfirmation } from '../../../../../shared/bots/bot-team-deployment-recovery'
import { botTeamTargetSnapshot } from '../../../../../shared/bots/bot-team-target'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'
import { displayBotTeamDeployment } from './bot-team-deployment-complete'
import {
  readBotTeamRecovery,
  saveBotTeamRecovery,
  type BotTeamDestination
} from './bot-team-recovery'

type Approval = {
  review: BotTeamReview
  destination: BotTeamDestination
  project: BotProjectGroupRef
}

export function useBotTeamDeployment({
  allowRecovery,
  setBusy,
  setError,
  onClose
}: {
  allowRecovery: boolean
  setBusy: (busy: 'review' | 'deploy' | null) => void
  setError: (error: string | null) => void
  onClose: () => void
}) {
  const t = useTranslate()
  const pending = useRef(false)
  const [approval, setReview] = useState<Approval | null>(null)
  const [recovery, setRecovery] = useState(() => (allowRecovery ? readBotTeamRecovery() : null))
  const [approvedOutsideSkills, setApprovedOutsideSkills] = useState<string[]>([])
  const review = approval?.review
  const canDeploy = !review?.skillLinks?.some(
    ({ id, outside }) => outside && !approvedOutsideSkills.includes(id)
  )
  const approveOutsideSkill = (id: string, approved: boolean): void => {
    setApprovedOutsideSkills((previous) =>
      approved ? [...new Set([...previous, id])] : previous.filter((entry) => entry !== id)
    )
  }
  const prepare = async (
    draft: BotTeamDraft,
    availableProject: BotProjectGroupOption
  ): Promise<void> => {
    if (pending.current) {
      return
    }
    pending.current = true
    setBusy('review')
    setError(null)
    setApprovedOutsideSkills([])
    try {
      const result = await callBotRpc<BotTeamReview>(
        availableProject.value,
        'bots.teams.review',
        draft
      )
      if (
        JSON.stringify(result.target) !==
        JSON.stringify(botTeamTargetSnapshot(availableProject.group))
      ) {
        setError(
          t(
            'bots.teams.projectChanged',
            'The project group changed. Check the destination and review again.'
          )
        )
      } else {
        setReview({
          review: result,
          project: availableProject.value,
          destination: {
            project: availableProject.label,
            computer: availableProject.hostLabel,
            detail:
              availableProject.detail === availableProject.hostLabel
                ? undefined
                : availableProject.detail
          }
        })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    setBusy(null)
    pending.current = false
  }

  const deploy = async (confirmation?: BotTeamRecoveryConfirmation): Promise<void> => {
    if (pending.current || !canDeploy || (!review && !recovery)) {
      return
    }
    const entry =
      recovery ??
      (approval && {
        id: createNonSecureContextUuid(),
        hostId: approval.project.hostId,
        projectGroupId: approval.project.id,
        destination: approval.destination
      })
    if (!entry) {
      return
    }
    pending.current = true
    setBusy('deploy')
    setError(null)
    setRecovery(entry)
    saveBotTeamRecovery(entry)
    let result: BotTeamDeployment
    try {
      if (confirmation) {
        result = await callBotRpc(entry, 'bots.teams.recovery.resume', confirmation)
      } else if (review) {
        result = await callBotRpc(entry, 'bots.teams.deploy', {
          id: entry.id,
          reviewKey: review.key,
          draft: review.draft,
          approvedOutsideSkills: approvedOutsideSkills.length ? approvedOutsideSkills : undefined
        })
      } else {
        result = await callBotRpc(entry, 'bots.teams.resume', { id: entry.id })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      const status = await callBotRpc<{ accepted: boolean }>(entry, 'bots.teams.status', {
        id: entry.id
      }).catch(() => null)
      if (status?.accepted === false) {
        saveBotTeamRecovery(entry, true)
        setRecovery(null)
      }
      if (status !== null) {
        setReview(null)
      }
      setBusy(null)
      pending.current = false
      return
    }
    pending.current = false
    await displayBotTeamDeployment(entry, result, t, onClose)
  }

  return {
    approval: approval && {
      ...approval,
      skillConsent: { approvedOutsideSkills, approveOutsideSkill, canDeploy }
    },
    review,
    recovery,
    prepare,
    deploy,
    clearReview: () => setReview(null),
    clearRecovery: () => {
      if (recovery) {
        saveBotTeamRecovery(recovery, true)
        setRecovery(null)
      }
    }
  }
}
