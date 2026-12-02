import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useHostBots } from '@/lib/bot-catalog'
import { callBotRpc } from '@/lib/bot-hosts'
import { useBotHostHas } from '@/lib/bot-host-status'
import { BOTS_TEAM_DEPLOYMENT_RUNTIME_CAPABILITY } from '../../../../../shared/bot-runtime-capabilities'
import { BotTeamDraftSchema } from '../../../../../shared/bots/bot-team-deployment'
import { newBotAgent } from '../../../../../shared/bots/bot-agent-choices'
import { BOT_NAME_MAX_LENGTH } from '../../../../../shared/bot-types'
import {
  botTeamBuiltInPermissions,
  BotTeamPresetConfigSchema,
  type BotTeamPresetConfig,
  type SavedBotTeamPreset
} from '../../../../../shared/bots/bot-team-library'
import {
  BOT_TEAM_PRESETS,
  builtInBotTeamPreset,
  type BotTeamPresetId
} from '../../../../../shared/bots/bot-team-presets'
import { botTeamTargetSnapshot } from '../../../../../shared/bots/bot-team-target'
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
import { BotTeamPresetPicker } from './BotTeamPresetPicker'
import { BotTeamDialogEditor, BotTeamDialogHeader } from './BotTeamDialogEditor'
import { BotTeamDialogActions } from './BotTeamDialogActions'
import { useBotTeamSmartDraft } from './use-bot-team-smart-draft'
import { BotTeamReviewPanel } from './BotTeamReviewPanel'
import { BotTeamRecoveryNotice } from './BotTeamRecoveryNotice'
import { useBotTeamDeployment } from './use-bot-team-deployment'
import { useBotTeamLibrary, type BotTeamSnapshotSource } from './use-bot-team-library'

const local = { hostId: LOCAL_EXECUTION_HOST_ID } as const
type Team = {
  mode: 'edit' | 'deploy'
  config: BotTeamPresetConfig
  id?: string
  revision?: string | null
  suggestionPreset?: BotTeamPresetId
  single?: boolean
  reason?: string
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
  const [busy, setBusy] = useState<'smart' | 'review' | 'deploy' | 'save' | null>(null)
  const pending = useRef(false)
  const { approval, review, recovery, prepare, deploy, clearReview, clearRecovery } =
    useBotTeamDeployment({ allowRecovery: !initialGroupId, onClose, setBusy, setError })
  const smart = useBotTeamSmartDraft()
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
  const destinations = options.filter((option) => option.value.hostId === LOCAL_EXECUTION_HOST_ID)
  const needsMcpChoice = team?.config.members.some(({ id }) =>
    Boolean(team.snapshotSources?.[id]?.mcpChoices)
  )
  const members = (team?.config.members ?? []).map((member) => {
    const choices = memberTargets[member.id]
    const target = (field: 'home' | 'sidebar') => {
      if (member.preferences?.[field] !== 'choose') {
        return undefined
      }
      const selected = destinations.find(({ value }) => value.id === choices?.[field])
      return selected && botTeamTargetSnapshot(selected.group)
    }
    return {
      ...member,
      agent: member.agent ?? defaultAgent,
      installBundledSkills: choices?.installBundledSkills || undefined,
      homeTarget: target('home'),
      sidebarTarget: target('sidebar')
    }
  })
  const draft = BotTeamDraftSchema.safeParse({
    preset: team?.single ? 'custom-single' : 'custom',
    builtInPreset: team?.suggestionPreset ?? builtInBotTeamPreset(team?.id),
    automations: team?.config.automations,
    name: team?.single ? members[0]?.name : team?.config.name,
    projectGroupId: project?.id,
    members
  })
  const canReview =
    team?.mode === 'deploy' &&
    Boolean(availableProject && usableHost) &&
    draft.success &&
    draft.data.members.every(
      (member) =>
        catalog.choices.includes(member.agent) &&
        (!member.assets?.skills?.some((skill) => skill.kind === 'bundled') ||
          member.installBundledSkills) &&
        (member.preferences?.home !== 'choose' || member.homeTarget) &&
        (member.preferences?.sidebar !== 'choose' || member.sidebarTarget)
    )

  const selectTeam = (next: Team): void => {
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
  const suggest = async (source: string): Promise<void> => {
    setBusy('smart')
    setError(null)
    const result = await smart.suggest(source)
    setBusy(null)
    if (result?.status !== 'ready' || !result.team) {
      setError(
        t(
          'bots.teams.smartFailed',
          'Smart could not suggest a setup. Try again or select a preset.'
        )
      )
      return
    }
    const suggestion = result.team
    selectTeam({
      mode: 'deploy',
      single: suggestion.preset === 'single',
      suggestionPreset: suggestion.preset === 'single' ? undefined : suggestion.preset,
      reason: suggestion.reason,
      config: {
        name: suggestion.name,
        members: suggestion.members.map((member) => ({
          ...member,
          ...botTeamBuiltInPermissions(
            suggestion.preset === 'single'
              ? 'ask'
              : BOT_TEAM_PRESETS[suggestion.preset].roles.find(({ id }) => id === member.id)?.tools
          ),
          ...(suggestion.preset === 'single'
            ? { preferences: { home: 'target', sidebar: 'target' } }
            : {})
        }))
      }
    })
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
        onClose()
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
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending.current && busy !== 'review' && busy !== 'deploy') {
          onClose()
        }
      }}
    >
      <DialogContent
        surface="security"
        scrollable
        busy={busy === 'deploy' || busy === 'review' || busy === 'save'}
        className="sm:max-w-[42rem]"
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
            onClose={onClose}
            onStop={clearRecovery}
            onResume={deploy}
            onError={setError}
          />
        ) : approval ? (
          <BotTeamReviewPanel {...approval} />
        ) : team ? (
          <BotTeamDialogEditor
            config={team.config}
            deploying={team.mode === 'deploy'}
            reason={team.reason}
            single={team.single}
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
              setProject(next)
              setError(null)
            }}
            onCopyName={setCopyName}
            onMemberTargets={(id, targets) =>
              setMemberTargets((previous) => ({ ...previous, [id]: targets }))
            }
            onChange={(config) => setTeam({ ...team, config })}
          />
        ) : library && !initialGroupId ? (
          <BotTeamPresetPicker
            busy={busy !== null}
            smartAvailable={smart.available}
            library={library}
            onPick={(preset, mode) => selectTeam({ ...preset, mode })}
            onNew={() => selectTeam({ mode: 'edit', config: { name: '', members: [] } })}
            onRestore={(preset) => void restorePreset(preset)}
            onSuggest={(goal) => void suggest(goal)}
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
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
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
            canReview={canReview}
            canDeploy={approval?.skillConsent.canDeploy !== false}
            canSave={Boolean(
              team?.config.name.trim() && team.config.members.length && !needsMcpChoice
            )}
            onCancel={onClose}
            onBack={() => {
              setError(null)
              if (copyName !== null) {
                setCopyName(null)
              } else if (review) {
                clearReview()
              } else {
                setTeam(null)
              }
            }}
            onStartCopy={() =>
              setCopyName(
                t('bots.teams.copyDefaultName', '{{name}} copy', {
                  name: team?.single ? team.config.members[0]?.name : team?.config.name
                }).slice(0, BOT_NAME_MAX_LENGTH)
              )
            }
            onSave={(asCopy) => void savePreset(asCopy)}
            onDeploy={() => void deploy()}
            onReview={() => {
              if (canReview && draft.success && availableProject) {
                void prepare(draft.data, availableProject)
              }
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
