// @protected-copy scope=file
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { callBotRpc } from '@/lib/bot-hosts'
import { botProjectGroupKey } from '../../../../../shared/bots/bot-project-groups'
import { skillLinkNeedsApproval } from '../../../../../shared/bots/bot-team-assets'
import type {
  BotTeamRecoveryConfirmation,
  BotTeamRecoveryDetails,
  BotTeamRecoveryProgress,
  BotTeamRecoveryReview
} from '../../../../../shared/bots/bot-team-deployment-recovery'
import { botTeamTargetSnapshot } from '../../../../../shared/bots/bot-team-target'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'
import type { BotTeamRecovery } from './bot-team-recovery'
import { BotTeamRecoveryMembers } from './BotTeamRecoveryMembers'
import { BotTeamReviewedSkillLink } from './BotTeamReviewedSkillLink'

type RecoveryBusy = 'review' | 'deploy' | null

async function runRecoveryRequest(
  kind: Exclude<RecoveryBusy, null>,
  onBusy: (busy: RecoveryBusy) => void,
  onError: (error: string | null) => void,
  action: () => Promise<void>
): Promise<void> {
  onBusy(kind)
  onError(null)
  try {
    await action()
  } catch (error) {
    onError(error instanceof Error ? error.message : String(error))
  } finally {
    onBusy(null)
  }
}

export function BotTeamRecoveryNotice({
  recovery,
  options,
  hostLabel,
  usableHost,
  busy,
  onBusy,
  onClose,
  onStop,
  onResume,
  onError
}: {
  recovery: BotTeamRecovery
  options: readonly BotProjectGroupOption[]
  hostLabel: string
  usableHost: boolean
  busy: boolean
  onBusy: (busy: RecoveryBusy) => void
  onClose: () => void
  onStop: () => void
  onResume: (confirmation?: BotTeamRecoveryConfirmation) => Promise<void>
  onError: (error: string | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const key = botProjectGroupKey({ hostId: recovery.hostId, id: recovery.projectGroupId })
  const original = options.find((option) => option.key === key)
  const saved = recovery.destination
  const { hostId, id: deploymentId } = recovery
  const [progress, setProgress] = useState<BotTeamRecoveryProgress | null>(null)
  const [progressAttempt, setProgressAttempt] = useState(0)
  const [progressUnavailable, setProgressUnavailable] = useState(false)
  const [details, setDetails] = useState<BotTeamRecoveryDetails | null>(null)
  const [selections, setSelections] = useState<Record<string, string>>({})
  const [confirmation, setConfirmation] = useState<{
    request: BotTeamRecoveryConfirmation
    review: BotTeamRecoveryReview
  } | null>(null)
  const [approvedSkillLinks, setApprovedSkillLinks] = useState<string[]>([])
  const [stopping, setStopping] = useState(false)
  useEffect(() => {
    if (!usableHost) {
      return
    }
    let current = true
    void callBotRpc<BotTeamRecoveryDetails | null>({ hostId }, 'bots.teams.recovery.details', {
      id: deploymentId
    }).then(
      (info) => {
        if (current) {
          setProgress(info)
          setProgressUnavailable(!info)
        }
      },
      () => {
        if (current) {
          setProgress(null)
          setProgressUnavailable(true)
        }
      }
    )
    return () => {
      current = false
    }
  }, [usableHost, hostId, deploymentId, progressAttempt])
  const readDetails = (stop: boolean): Promise<void> =>
    runRecoveryRequest('review', onBusy, onError, async () => {
      const info = await callBotRpc<BotTeamRecoveryDetails | null>(
        recovery,
        'bots.teams.recovery.details',
        { id: recovery.id }
      )
      setDetails(info)
      setProgress(info)
      setProgressUnavailable(!info)
      setSelections({})
      setConfirmation(null)
      setStopping(stop && Boolean(info))
      if (!info) {
        onError(
          t(
            'bots.teams.recoveryUnavailable',
            'This deployment is no longer waiting for changes. Try Resume deployment.'
          )
        )
      }
    })
  const choices =
    details?.placements.map((placement) => {
      const id = `${placement.memberIndex}:${placement.field}`
      const value = selections[id] ?? placement.currentTargetId
      const selected = options.find((option) => option.value.id === value)
      return {
        ...placement,
        id,
        value,
        target: value === ':unassigned' ? null : selected && botTeamTargetSnapshot(selected.group)
      }
    }) ?? []
  const reviewChanges = async (): Promise<void> => {
    if (!details?.targetName || choices.some(({ target }) => target === undefined)) {
      return
    }
    await runRecoveryRequest('review', onBusy, onError, async () => {
      const selection = {
        id: recovery.id,
        placements: choices.map(({ memberIndex, field, target }) => ({
          memberIndex,
          field,
          target: target ?? null
        }))
      }
      const review = await callBotRpc<BotTeamRecoveryReview>(
        recovery,
        'bots.teams.recovery.review',
        selection
      )
      setApprovedSkillLinks([])
      setConfirmation({ request: { ...selection, key: review.key }, review })
    })
  }
  const stop = (): Promise<void> =>
    runRecoveryRequest('deploy', onBusy, onError, async () => {
      await callBotRpc(recovery, 'bots.teams.recovery.stop', { id: recovery.id })
      onStop()
    })
  const resume = async (): Promise<void> => {
    const confirmed = confirmation
    setConfirmation(null)
    setDetails(null)
    await onResume(
      confirmed
        ? {
            ...confirmed.request,
            approvedSkillLinks: approvedSkillLinks.length ? approvedSkillLinks : undefined
          }
        : undefined
    )
    setProgressAttempt((attempt) => attempt + 1)
  }
  const disabled = busy || !usableHost
  const shownProgress = confirmation?.review.progress ?? details ?? progress
  const projectLabel = (option: BotProjectGroupOption): string => {
    const sameName = options.filter(({ label }) => label === option.label)
    return sameName.length < 2
      ? option.label
      : t('bots.teams.recoveryNumberedTarget', '{{project}} · Group {{number}}', {
          project: option.label,
          number: sameName.findIndex(({ key }) => key === option.key) + 1
        })
  }
  const reviewedSkillLinks = confirmation?.review.skillLinks ?? []
  const canConfirm = reviewedSkillLinks.every(
    (link) => !skillLinkNeedsApproval(link) || approvedSkillLinks.includes(link.id)
  )
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('bots.teams.recoveryTitle', 'Resume team deployment')}</DialogTitle>
        <DialogDescription>
          {t(
            'bots.teams.resumeDescription',
            'Resume the deployment you confirmed for {{project}} on {{computer}}.',
            {
              project:
                saved?.project ?? original?.label ?? t('bots.projectGroup.field', 'Project group'),
              computer: saved?.computer ?? original?.hostLabel ?? hostLabel
            }
          )}
        </DialogDescription>
      </DialogHeader>
      {shownProgress ? <BotTeamRecoveryMembers progress={shownProgress} /> : null}
      {!shownProgress && usableHost && progressUnavailable ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t(
            'bots.teams.recoveryProgressUnavailable',
            'Member progress is unavailable. Try Resume deployment.'
          )}
        </p>
      ) : null}
      {details ? (
        <div className="grid gap-3 rounded-md border p-3">
          {stopping ? (
            <p className="text-sm">
              {t(
                'bots.teams.recoveryStopExplanation',
                'Stop creating the remaining Bots. You can choose another preset afterward.'
              )}
            </p>
          ) : details.targetName ? (
            <>
              <p className="text-sm">
                {t('bots.teams.recoveryTeamDestination', 'Team destination: {{target}}', {
                  target: confirmation?.review.targetName ?? details.targetName
                })}
              </p>
              {choices.some(({ field }) => field === 'home') ? (
                <p className="text-sm text-muted-foreground">
                  {t(
                    'bots.teams.recoverySavedHome',
                    'A saved Bot’s Home moves only if it still uses the previous assignment.'
                  )}
                </p>
              ) : null}
              {choices.map(({ id, name, memberIndex, field, previousName, value }) => {
                const label =
                  field === 'home'
                    ? t('bots.teams.recoveryMemberHome', 'Home for {{name}}', { name })
                    : t('bots.teams.recoveryMemberSidebar', 'Sidebar placement for {{name}}', {
                        name
                      })
                const unassigned = t('bots.teams.unassigned', 'Unassigned')
                const confirmed = confirmation?.request.placements.find(
                  (placement) => placement.memberIndex === memberIndex && placement.field === field
                )?.target
                const confirmedOption =
                  confirmed && options.find(({ value }) => value.id === confirmed.id)
                return (
                  <div key={id} className="grid gap-1">
                    <Label htmlFor={id}>{label}</Label>
                    <p className="text-xs text-muted-foreground">
                      {t('bots.teams.recoveryPreviousTarget', 'Previously reviewed: {{target}}', {
                        target: previousName
                      })}
                    </p>
                    {confirmation ? (
                      <p className="text-sm">
                        {confirmedOption
                          ? projectLabel(confirmedOption)
                          : (confirmed?.name ?? unassigned)}
                      </p>
                    ) : (
                      <Select
                        value={value ?? ''}
                        onValueChange={(next) => setSelections({ ...selections, [id]: next })}
                      >
                        <SelectTrigger id={id}>
                          <SelectValue
                            placeholder={t(
                              'bots.teams.recoverySelectTarget',
                              'Choose a replacement target'
                            )}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value=":unassigned">{unassigned}</SelectItem>
                          {options.map((option) => (
                            <SelectItem key={option.key} value={option.value.id}>
                              {projectLabel(option)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )
              })}
              {reviewedSkillLinks.length > 0 ? (
                <ul className="grid gap-2 text-sm">
                  {reviewedSkillLinks.map((link) => (
                    <BotTeamReviewedSkillLink
                      key={link.id}
                      link={link}
                      memberName={link.memberName}
                      checked={approvedSkillLinks.includes(link.id)}
                      onChange={(id, approved) =>
                        setApprovedSkillLinks((previous) =>
                          approved
                            ? [...new Set([...previous, id])]
                            : previous.filter((entry) => entry !== id)
                        )
                      }
                    />
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="text-sm">
              {t(
                'bots.teams.recoveryMissingTeamTarget',
                'The team’s Project Group is unavailable. Stop this deployment to keep any saved Bots.'
              )}
            </p>
          )}
        </div>
      ) : null}
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          {t('bots.teams.cancel', 'Cancel')}
        </Button>
        {stopping ? (
          <>
            <Button variant="outline" disabled={busy} onClick={() => setStopping(false)}>
              {t('bots.teams.back', 'Back')}
            </Button>
            <Button variant="destructive" disabled={disabled} onClick={() => void stop()}>
              {t('bots.teams.recoveryStopConfirm', 'Stop and keep saved Bots')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" disabled={disabled} onClick={() => void readDetails(true)}>
              {t('bots.teams.recoveryStop', 'Stop deployment')}
            </Button>
            {details ? (
              confirmation ? (
                <>
                  <Button variant="outline" disabled={busy} onClick={() => setConfirmation(null)}>
                    {t('bots.teams.back', 'Back')}
                  </Button>
                  <Button disabled={disabled || !canConfirm} onClick={() => void resume()}>
                    {t('bots.teams.recoveryConfirm', 'Confirm and resume')}
                  </Button>
                </>
              ) : (
                <Button
                  disabled={
                    disabled ||
                    !details.targetName ||
                    choices.some(({ target }) => target === undefined)
                  }
                  onClick={() => void reviewChanges()}
                >
                  {t('bots.teams.recoveryReview', 'Review recovery')}
                </Button>
              )
            ) : (
              <>
                <Button
                  variant="outline"
                  disabled={disabled}
                  onClick={() => void readDetails(false)}
                >
                  {progress?.requiresAutomationConditionSetup
                    ? t('bots.teams.recoveryReview', 'Review recovery')
                    : t('bots.teams.recoveryReviewTargets', 'Review changed targets')}
                </Button>
                <Button disabled={disabled} onClick={() => void resume()}>
                  {t('bots.teams.resume', 'Resume deployment')}
                </Button>
              </>
            )}
          </>
        )}
      </DialogFooter>
    </>
  )
}
