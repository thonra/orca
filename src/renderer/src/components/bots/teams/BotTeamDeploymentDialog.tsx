import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SmartDraftTrigger } from '@/components/creation/SmartDraftTrigger'
import { toast } from 'sonner'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useHostBots } from '@/lib/bot-catalog'
import { callBotRpc } from '@/lib/bot-hosts'
import { useBotHostHas } from '@/lib/bot-host-status'
import { cn } from '@/lib/class-names'
import { BOTS_TEAM_DEPLOYMENT_RUNTIME_CAPABILITY } from '../../../../../shared/bot-runtime-capabilities'
import { newBotAgent } from '../../../../../shared/bots/bot-agent-choices'
import { BOT_NAME_MAX_LENGTH } from '../../../../../shared/bot-types'
import {
  BotTeamPresetConfigSchema,
  type BotTeamPresetConfig,
  type SavedBotTeamPreset
} from '../../../../../shared/bots/bot-team-library'
import { refusedTeamCredential } from '../../../../../shared/bots/bot-team-credentials'
import {
  builtInBotTeamPreset,
  type BotTeamPresetId
} from '../../../../../shared/bots/bot-team-presets'
import {
  botSmartCurrentTeam,
  type BotSmartTeamDraft
} from '../../../../../shared/bots/bot-smart-team-draft'
import {
  matchesProjectGroup,
  type BotProjectGroupRef
} from '../../../../../shared/bots/bot-project-groups'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseRoutableExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { useBotAgentMenu } from '../use-bot-agent-choices'
import { useBotProjectGroupOptions } from '../use-bot-project-group-options'
import { freeBotName } from '../sharing/new-bot-from-share'
import type { BotTeamMemberTargets } from './BotTeamMemberPreferences'
import { BotTeamDialogNotices } from './BotTeamDialogNotices'
import { BotTeamPresetPicker } from './BotTeamPresetPicker'
import { reviewableBotTeamDraft } from './bot-team-deployment-draft'
import { BotTeamDialogEditor, BotTeamDialogHeader } from './BotTeamDialogEditor'
import { BotTeamDialogActions } from './BotTeamDialogActions'
import { useBotTeamSmartDraft } from './use-bot-team-smart-draft'
import { reconcileBotTeamSmartDraft } from './bot-team-smart-reconciliation'
import { BotTeamReviewPanel } from './BotTeamReviewPanel'
import { BotTeamRecoveryNotice } from './BotTeamRecoveryNotice'
import { BotTeamSmartPanel } from './BotTeamSmartPanel'
import { useBotTeamDeployment } from './use-bot-team-deployment'
import { useBotTeamLibrary, type BotTeamSnapshotSource } from './use-bot-team-library'

const local = { hostId: LOCAL_EXECUTION_HOST_ID } as const
type Team = {
  mode: 'edit' | 'deploy'
  config: BotTeamPresetConfig
  id?: string
  revision?: string | null
  suggestionPreset?: BotTeamPresetId
  flexible?: boolean
  snapshotSources?: Record<string, BotTeamSnapshotSource>
}

export default function BotTeamDeploymentDialog({
  initialProject,
  initialGroupId,
  onClose
}: {
  initialProject?: BotProjectGroupRef
  initialGroupId?: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [project, setProject] = useState<BotProjectGroupRef | null>(initialProject ?? null)
  const [team, setTeam] = useState<Team | null>(null)
  const [memberTargets, setMemberTargets] = useState<Record<string, BotTeamMemberTargets>>({})
  const [copyName, setCopyName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'review' | 'deploy' | 'save' | null>(null)
  const pending = useRef(false)
  const smart = useBotTeamSmartDraft()
  const close = (): void => {
    smart.stop()
    onClose()
  }
  const { approval, review, recovery, prepare, deploy, clearReview, clearRecovery } =
    useBotTeamDeployment({ allowRecovery: !initialGroupId, onClose: close, setBusy, setError })
  const { library, setLibrary, reloadLibrary } = useBotTeamLibrary(
    initialGroupId,
    setTeam,
    setError
  )

  const selectedHost = recovery?.hostId ?? project?.hostId ?? LOCAL_EXECUTION_HOST_ID
  const { options, fallbackHostLabel } = useBotProjectGroupOptions(selectedHost)
  const availableProject = options.find((option) => matchesProjectGroup(option.value, project))
  const host = parseRoutableExecutionHostId(selectedHost)
  const hostId = host && host.kind !== 'ssh' ? host.id : LOCAL_EXECUTION_HOST_ID
  const hostSupported = useBotHostHas(hostId, BOTS_TEAM_DEPLOYMENT_RUNTIME_CAPABILITY)
  const usableHost = host?.kind === 'local' && hostSupported
  const hostLabel = fallbackHostLabel ?? selectedHost
  const catalog = useBotAgentMenu(local.hostId, Boolean(team && !review), undefined, true)
  const defaultAgent = newBotAgent(catalog.choices, catalog.defaultAgent)
  const existingBots = useHostBots(LOCAL_EXECUTION_HOST_ID)
  const builtInPreset = team?.suggestionPreset ?? builtInBotTeamPreset(team?.id)
  const single = team?.flexible && team.config.members.length === 1
  const destinations = options.filter((option) => option.value.hostId === LOCAL_EXECUTION_HOST_ID)
  const needsMcpChoice = team?.config.members.some(({ id }) =>
    Boolean(team.snapshotSources?.[id]?.mcpChoices)
  )
  const draft =
    team?.mode === 'deploy' && availableProject && usableHost
      ? reviewableBotTeamDraft({
          config: team.config,
          projectGroupId: availableProject.value.id,
          builtInPreset,
          single,
          agents: catalog.choices,
          defaultAgent,
          destinations,
          memberTargets
        })
      : undefined

  const selectTeam = (next: Team): void => {
    smart.reset()
    if (next.mode === 'deploy') {
      const names = existingBots.map(({ name }) => ({ name }))
      const members = next.config.members.map((member) => {
        const name = freeBotName(member.name, names)
        names.push({ name })
        return { ...member, name }
      })
      setTeam({ ...next, config: { ...next.config, members } })
    } else {
      setTeam(next)
    }
    setCopyName(null)
    setMemberTargets({})
    setError(null)
  }
  const applySuggestion = (suggestion: BotSmartTeamDraft): void => {
    const config = reconcileBotTeamSmartDraft(suggestion, team?.config, existingBots)
    setTeam(
      team
        ? { ...team, config }
        : {
            mode: 'deploy',
            config,
            suggestionPreset: suggestion.preset,
            flexible: !suggestion.preset
          }
    )
    setError(null)
  }

  const savePreset = async (asCopy: boolean): Promise<void> => {
    if (!team || pending.current || needsMcpChoice) {
      return
    }
    const parsed = BotTeamPresetConfigSchema.safeParse({
      ...team.config,
      name: asCopy ? copyName : team.config.name
    })
    if (!parsed.success) {
      setError(
        parsed.error.issues.some((issue) => issue.path[0] === 'automations')
          ? t('bots.teams.invalidAutomationRules', 'Review the automation rules before saving.')
          : t('bots.teams.invalidPreset', 'Enter a team name and a distinct name for each Bot.')
      )
      return
    }
    pending.current = true
    smart.stop()
    setBusy('save')
    setError(null)
    try {
      const rows = await callBotRpc<SavedBotTeamPreset[]>(local, 'bots.teams.presets.save', {
        id: asCopy ? undefined : team.id,
        revision: asCopy ? null : (team.revision ?? null),
        config: parsed.data
      })
      setLibrary(rows)
      setCopyName(null)
      toast.success(t('bots.teams.presetSaved', 'Team preset saved'))
      if (!asCopy && initialGroupId) {
        close()
      } else if (!asCopy) {
        setTeam(null)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    pending.current = false
    setBusy(null)
  }

  const restorePreset = async ({ id, revision }: SavedBotTeamPreset): Promise<void> => {
    if (pending.current) {
      return
    }
    pending.current = true
    setBusy('save')
    setError(null)
    try {
      setLibrary(
        await callBotRpc<SavedBotTeamPreset[]>(local, 'bots.teams.presets.restore', {
          id,
          revision
        })
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    pending.current = false
    setBusy(null)
  }

  const recovering = recovery !== null && !review
  const canShowSmart =
    !initialGroupId && !recovering && !approval && library && team?.mode !== 'edit'
  const showSmart = canShowSmart && smart.open
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending.current && busy !== 'review' && busy !== 'deploy') {
          close()
        }
      }}
    >
      <DialogContent
        surface="security"
        scrollable
        busy={busy === 'deploy' || busy === 'review' || busy === 'save'}
        className={showSmart ? 'sm:max-w-[56rem]' : 'sm:max-w-[42rem]'}
      >
        {recovering ? null : (
          <BotTeamDialogHeader
            reviewing={Boolean(review)}
            editing={team?.mode === 'edit' || Boolean(initialGroupId)}
            deploying={team?.mode === 'deploy'}
          />
        )}
        {recovering ? (
          <BotTeamRecoveryNotice
            recovery={recovery}
            options={destinations}
            hostLabel={hostLabel}
            usableHost={usableHost}
            busy={busy !== null}
            onBusy={setBusy}
            onClose={close}
            onStop={clearRecovery}
            onResume={deploy}
            onError={setError}
          />
        ) : approval ? (
          <BotTeamReviewPanel {...approval} />
        ) : (
          <div
            className={cn(
              'grid min-w-0 gap-4',
              showSmart && 'sm:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]'
            )}
          >
            <div className="grid min-w-0 content-start gap-4">
              {canShowSmart && !showSmart ? (
                <SmartDraftTrigger
                  className="justify-self-start"
                  disabled={busy !== null}
                  onClick={() => smart.changeOpen(true)}
                />
              ) : null}
              {team ? (
                <BotTeamDialogEditor
                  config={team.config}
                  deploying={team.mode === 'deploy'}
                  flexible={team.flexible}
                  preset={builtInPreset}
                  single={single}
                  busy={busy !== null}
                  menu={catalog}
                  project={project}
                  hostLabel={hostLabel}
                  usableHost={usableHost}
                  ready={Boolean(defaultAgent)}
                  destinations={destinations}
                  memberTargets={memberTargets}
                  snapshotSources={team.snapshotSources}
                  onMcpReviewed={(id) =>
                    setTeam((current) => {
                      const sources = current?.snapshotSources
                      if (!current || !sources?.[id]) {
                        return current
                      }
                      const { assets } = sources[id]
                      return { ...current, snapshotSources: { ...sources, [id]: { assets } } }
                    })
                  }
                  copyName={copyName}
                  onProject={(next) => {
                    smart.edited()
                    setProject(next)
                    setError(null)
                  }}
                  onCopyName={setCopyName}
                  onMemberTargets={(id, targets) => {
                    smart.edited()
                    setMemberTargets((previous) => ({ ...previous, [id]: targets }))
                  }}
                  onChange={(config) => {
                    smart.edited()
                    setTeam({ ...team, config })
                    setError((shown) => (shown && refusedTeamCredential(shown) ? null : shown))
                  }}
                />
              ) : library && !initialGroupId ? (
                <BotTeamPresetPicker
                  busy={busy !== null}
                  library={library}
                  onPick={(preset, mode) => selectTeam({ ...preset, mode })}
                  onNew={() => selectTeam({ mode: 'edit', config: { name: '', members: [] } })}
                  onRestore={(preset) => void restorePreset(preset)}
                />
              ) : error ? (
                <Button
                  className="justify-self-start"
                  variant="outline"
                  onClick={() => {
                    setError(null)
                    reloadLibrary()
                  }}
                >
                  {t('bots.teams.retryLoad', 'Try again')}
                </Button>
              ) : (
                <p role="status" className="text-sm text-muted-foreground">
                  {t('bots.teams.loadingPresets', 'Loading team configuration…')}
                </p>
              )}
            </div>
            {showSmart ? (
              <BotTeamSmartPanel
                smart={smart}
                currentTeam={team ? botSmartCurrentTeam(team.config, builtInPreset) : undefined}
                onApply={applySuggestion}
              />
            ) : null}
          </div>
        )}
        <BotTeamDialogNotices config={recovering ? undefined : team?.config} error={error} />
        {recovering ? null : (
          <BotTeamDialogActions
            busy={busy}
            reviewing={Boolean(review)}
            showBack={Boolean(team && !recovery && !initialGroupId)}
            saveCopy={copyName !== null}
            canSaveCopy={Boolean(copyName?.trim() && !needsMcpChoice)}
            showSaveCopy={Boolean(
              team &&
              !review &&
              !recovery &&
              copyName === null &&
              (team.id || team.mode === 'deploy')
            )}
            mode={team?.mode}
            usableHost={usableHost}
            canReview={Boolean(draft)}
            canDeploy={approval?.skillConsent.canDeploy !== false}
            canSave={Boolean(
              team?.config.name.trim() && team.config.members.length && !needsMcpChoice
            )}
            onCancel={close}
            onBack={() => {
              setError(null)
              if (copyName !== null) {
                setCopyName(null)
              } else if (review) {
                clearReview()
              } else {
                smart.reset()
                setTeam(null)
              }
            }}
            onStartCopy={() =>
              setCopyName(
                t('bots.teams.copyDefaultName', '{{name}} copy', {
                  name: single ? team?.config.members[0]?.name : team?.config.name
                }).slice(0, BOT_NAME_MAX_LENGTH)
              )
            }
            onSave={(asCopy) => void savePreset(asCopy)}
            onDeploy={() => void deploy()}
            onReview={() => {
              if (draft && availableProject) {
                smart.stop()
                void prepare(draft, availableProject)
              }
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
