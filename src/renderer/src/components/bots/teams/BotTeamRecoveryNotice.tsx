// @protected-copy scope=file
import { useState } from 'react'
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
import type { BotTeamReview } from '../../../../../shared/bots/bot-team-deployment'
import type {
  BotTeamRecoveryConfirmation,
  BotTeamRecoveryDetails
} from '../../../../../shared/bots/bot-team-deployment-recovery'
import {
  botTeamTargetSnapshot,
  type BotTeamTarget
} from '../../../../../shared/bots/bot-team-target'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'
import type { BotTeamRecovery } from './bot-team-recovery'

function targetLabel(target: BotTeamTarget): string {
  const location = target.defaultWorkingDirectory ?? target.parentPath
  return location ? `${target.name} · ${location}` : target.name
}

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
  const [details, setDetails] = useState<BotTeamRecoveryDetails | null>(null)
  const [selections, setSelections] = useState<Record<string, string>>({})
  const [confirmation, setConfirmation] = useState<{
    request: BotTeamRecoveryConfirmation
    target: BotTeamTarget
  } | null>(null)
  const [stopping, setStopping] = useState(false)
  const readDetails = (stop: boolean): Promise<void> =>
    runRecoveryRequest('review', onBusy, onError, async () => {
      const info = await callBotRpc<BotTeamRecoveryDetails | null>(
        recovery,
        'bots.teams.recovery.details',
        { id: recovery.id }
      )
      setDetails(info)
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
      const id = `${placement.roleId}:${placement.field}`
      const value = selections[id] ?? placement.current?.id
      const selected = options.find((option) => option.value.id === value)
      return {
        ...placement,
        id,
        value,
        target: value === ':unassigned' ? null : selected && botTeamTargetSnapshot(selected.group)
      }
    }) ?? []
  const reviewChanges = async (): Promise<void> => {
    if (!details?.target || choices.some(({ target }) => target === undefined)) {
      return
    }
    await runRecoveryRequest('review', onBusy, onError, async () => {
      const selection = {
        id: recovery.id,
        placements: choices.map(({ roleId, field, target }) => ({
          roleId,
          field,
          target: target ?? null
        }))
      }
      const review = await callBotRpc<BotTeamReview>(
        recovery,
        'bots.teams.recovery.review',
        selection
      )
      setConfirmation({ request: { ...selection, key: review.key }, target: review.target })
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
    await onResume(confirmed?.request)
  }
  const disabled = busy || !usableHost
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('bots.teams.recoveryTitle', 'Resume team deployment')}</DialogTitle>
        <DialogDescription>
          {t(
            'bots.teams.resumeDescription',
            'Resume the deployment you confirmed for {{project}} on {{computer}}.',
            {
              project: saved?.project ?? original?.label ?? recovery.projectGroupId,
              computer: saved?.detail ?? saved?.computer ?? original?.detail ?? hostLabel
            }
          )}
        </DialogDescription>
      </DialogHeader>
      {details ? (
        <div className="grid gap-3 rounded-md border p-3">
          <p className="text-sm font-medium">{details.name}</p>
          <p className="text-sm text-muted-foreground">
            {details.savedBotNames.length
              ? t(
                  'bots.teams.recoverySavedBots',
                  'Already saved: {{bots}}. Their settings and permissions are kept.',
                  { bots: details.savedBotNames.join(', ') }
                )
              : t('bots.teams.recoveryNoSavedBots', 'No Bots have been saved yet.')}
          </p>
          {details.groupSaved ? (
            <p className="text-sm text-muted-foreground">
              {t(
                'bots.teams.recoverySavedGroup',
                'The Bot Group is already saved and will be kept.'
              )}
            </p>
          ) : null}
          {stopping ? (
            <p className="text-sm">
              {t(
                'bots.teams.recoveryStopExplanation',
                'Stop creating the remaining Bots. You can choose another preset afterward.'
              )}
            </p>
          ) : details.target ? (
            <>
              <p className="text-sm">
                {t('bots.teams.recoveryTeamDestination', 'Team destination: {{target}}', {
                  target: targetLabel(confirmation?.target ?? details.target)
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
              {choices.map(({ id, name, roleId, field, previous, value }) => {
                const label =
                  field === 'home'
                    ? t('bots.teams.recoveryMemberHome', 'Home for {{name}}', { name })
                    : t('bots.teams.recoveryMemberSidebar', 'Sidebar placement for {{name}}', {
                        name
                      })
                const unassigned = t('bots.teams.unassigned', 'Unassigned')
                const confirmed = confirmation?.request.placements.find(
                  (placement) => placement.roleId === roleId && placement.field === field
                )?.target
                return (
                  <div key={id} className="grid gap-1">
                    <Label htmlFor={id}>{label}</Label>
                    <p className="text-xs text-muted-foreground">
                      {t('bots.teams.recoveryPreviousTarget', 'Previously reviewed: {{target}}', {
                        target: targetLabel(previous)
                      })}
                    </p>
                    {confirmation ? (
                      <p className="text-sm">{confirmed ? targetLabel(confirmed) : unassigned}</p>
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
                              {targetLabel(botTeamTargetSnapshot(option.group))}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )
              })}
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
                  <Button disabled={disabled} onClick={() => void resume()}>
                    {t('bots.teams.recoveryConfirm', 'Confirm and resume')}
                  </Button>
                </>
              ) : (
                <Button
                  disabled={
                    disabled ||
                    !details.target ||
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
                  {t('bots.teams.recoveryReviewTargets', 'Review changed targets')}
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
