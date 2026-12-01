import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useHostBots, openBotHomeTab } from '@/lib/bot-catalog'
import { stampBotHost } from '@/lib/bot-catalog-snapshot'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { stampBotGroupHost } from '@/lib/bot-group-catalog-snapshot'
import { callBotRpc } from '@/lib/bot-hosts'
import { refreshBotHost } from '@/lib/bot-host-refresh'
import { useBotHostHas } from '@/lib/bot-host-status'
import { useAppStore } from '@/store'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { BOTS_TEAM_DEPLOYMENT_RUNTIME_CAPABILITY } from '../../../../../shared/bot-runtime-capabilities'
import {
  BotTeamDraftSchema,
  canUseTeamPermission,
  type BotTeamDeployment,
  type BotTeamMemberDraft,
  type BotTeamReview
} from '../../../../../shared/bots/bot-team-deployment'
import { newBotAgent } from '../../../../../shared/bots/bot-agent-choices'
import { BOT_TEAM_PRESETS, type BotTeamRole } from '../../../../../shared/bots/bot-team-presets'
import {
  matchesProjectGroup,
  projectGroupRef,
  type BotProjectGroupRef
} from '../../../../../shared/bots/bot-project-groups'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseRoutableExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useSmartDraftAgent } from '../../creation/use-smart-draft-agent'
import { useBotAgentMenu } from '../use-bot-agent-choices'
import { freeBotName } from '../sharing/new-bot-from-share'
import { BotTeamEditPanel, type Team } from './BotTeamEditPanel'
import { BotTeamPresetPicker } from './BotTeamPresetPicker'
import { BotTeamReviewPanel } from './BotTeamReviewPanel'
import { readBotTeamRecovery, saveBotTeamRecovery } from './bot-team-recovery'

type RoleEdit = BotTeamRole & Partial<Pick<BotTeamMemberDraft, 'agent' | 'launch'>>

export default function BotTeamDeploymentDialog({
  initialProject,
  onClose
}: {
  initialProject?: BotProjectGroupRef
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [project, setProject] = useState<BotProjectGroupRef | null>(initialProject ?? null)
  const [team, setTeam] = useState<Team | null>(null)
  const [edits, setEdits] = useState<Record<string, RoleEdit>>({})
  const [review, setReview] = useState<BotTeamReview | null>(null)
  const [recovery, setRecovery] = useState(readBotTeamRecovery)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'smart' | 'review' | 'deploy' | null>(null)
  const operation = useRef<string | null>(null)
  const pending = useRef(false)
  const { agent: smartAgent, ensureAgents } = useSmartDraftAgent()
  useEffect(() => {
    void ensureAgents()
    return () => {
      if (operation.current) {
        void window.api.botDraft?.cancel(operation.current).catch(() => {})
      }
      operation.current = null
    }
  }, [ensureAgents])

  const availableProject = useAppStore((state) =>
    state.projectGroups.find((group) => matchesProjectGroup(projectGroupRef(group), project))
  )
  const selectedHost = recovery?.hostId ?? project?.hostId ?? LOCAL_EXECUTION_HOST_ID
  const host = parseRoutableExecutionHostId(selectedHost)
  const hostId = host && host.kind !== 'ssh' ? host.id : LOCAL_EXECUTION_HOST_ID
  const hostSupported = useBotHostHas(hostId, BOTS_TEAM_DEPLOYMENT_RUNTIME_CAPABILITY)
  const usableHost = host && host.kind !== 'ssh' && hostSupported
  const hostLabel = useAppStore((state) =>
    selectExecutionHostDisplayLabel(state, selectedHost, { t })
  )
  const catalog = useBotAgentMenu(
    hostId,
    Boolean(usableHost && project && team && !review),
    undefined,
    true
  )
  const choices = catalog.choices.filter(canUseTeamPermission)
  const defaultAgent = newBotAgent(choices, catalog.defaultAgent)
  const existingBots = useHostBots(hostId)
  const names = existingBots.map(({ name }) => ({ name }))
  const members = (team?.roles ?? []).map((role) => {
    const edit = edits[role.id]
    if (edit) {
      names.push({ name: edit.name })
      return { ...edit, agent: edit.agent ?? defaultAgent ?? 'claude' }
    }
    const name = freeBotName(role.name, names)
    names.push({ name })
    return { ...role, name, agent: defaultAgent ?? 'claude' } satisfies BotTeamMemberDraft
  })
  const draft = BotTeamDraftSchema.safeParse({
    preset: team?.preset,
    name: team?.preset === 'single' ? members[0]?.name : team?.name,
    projectGroupId: project?.id,
    members
  })
  const canReview =
    Boolean(availableProject && usableHost && defaultAgent) &&
    draft.success &&
    members.every((member) => choices.includes(member.agent))

  const selectTeam = (next: Team): void => {
    setTeam(next)
    setEdits({})
    setError(null)
  }
  const suggest = async (source: string): Promise<void> => {
    if (!smartAgent || !window.api.botDraft || operation.current) {
      return
    }
    const requestId = createNonSecureContextUuid()
    operation.current = requestId
    setBusy('smart')
    setError(null)
    const result = await window.api.botDraft
      .generate({
        requestId,
        agent: smartAgent,
        mode: 'team',
        source,
        history: [],
        currentDraft: { name: '', purpose: '' }
      })
      .catch(() => null)
    if (operation.current !== requestId) {
      return
    }
    operation.current = null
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
    const defaults = suggestion.preset === 'single' ? [] : BOT_TEAM_PRESETS[suggestion.preset].roles
    selectTeam({
      preset: suggestion.preset,
      name: suggestion.name,
      reason: suggestion.reason,
      roles: suggestion.members.map((member, index) => ({
        ...member,
        tools: defaults[index]?.tools ?? 'ask'
      }))
    })
  }

  const prepare = async (): Promise<void> => {
    if (!canReview || !draft.success || pending.current) {
      return
    }
    pending.current = true
    setBusy('review')
    setError(null)
    try {
      setReview(await callBotRpc<BotTeamReview>({ hostId }, 'bots.teams.review', draft.data))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    setBusy(null)
    pending.current = false
  }

  const deploy = async (): Promise<void> => {
    if (pending.current || (!review && !recovery)) {
      return
    }
    const entry =
      recovery ??
      (review && {
        id: createNonSecureContextUuid(),
        hostId,
        projectGroupId: review.draft.projectGroupId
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
      result = review
        ? await callBotRpc(entry, 'bots.teams.deploy', {
            id: entry.id,
            reviewKey: review.key,
            draft: review.draft
          })
        : await callBotRpc(entry, 'bots.teams.resume', { id: entry.id })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      const status = await callBotRpc<{ accepted: boolean }>(entry, 'bots.teams.status', {
        id: entry.id
      }).catch(() => null)
      if (status?.accepted === false) {
        saveBotTeamRecovery(entry, true)
        setRecovery(null)
        setReview(null)
      }
      setBusy(null)
      pending.current = false
      return
    }
    const destination = { id: entry.projectGroupId, hostId: entry.hostId }
    const store = useAppStore.getState()
    const group = result.group && stampBotGroupHost(entry.hostId, result.group)
    const bot = result.bots[0] && stampBotHost(entry.hostId, result.bots[0])
    if (!group && bot) {
      store.setBotProjectGroup(bot, destination)
    }
    store.setBotProjectGroupFilter(destination)
    saveBotTeamRecovery(entry, true)
    pending.current = false
    onClose()
    toast.success(
      group
        ? t('bots.teams.deployed', 'Deployed {{name}}', { name: group.name })
        : t('bots.teams.botCreated', 'Created {{name}}', { name: bot?.name })
    )
    try {
      await refreshBotHost(entry.hostId)
      if (group) {
        await openBotGroup(group)
      } else if (bot) {
        await openBotHomeTab(bot)
      }
    } catch {
      toast.error(
        t('bots.teams.openFailed', 'The deployment finished. Open it from the Bots sidebar.')
      )
    }
  }

  const chooseProject = (next: BotProjectGroupRef): void => {
    if (next.hostId !== project?.hostId) {
      setEdits((current) =>
        Object.fromEntries(
          Object.entries(current).map(([id, { agent: _agent, launch: _launch, ...member }]) => [
            id,
            member
          ])
        )
      )
    }
    setProject(next)
    setError(null)
  }

  const recovering = recovery !== null && !review
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending.current) {
          onClose()
        }
      }}
    >
      <DialogContent
        surface="security"
        scrollable
        busy={busy === 'deploy' || busy === 'review'}
        className="sm:max-w-[42rem]"
      >
        <DialogHeader>
          <DialogTitle>
            {review
              ? t('bots.teams.review', 'Review deployment')
              : t('bots.teams.title', 'Deploy a preset team')}
          </DialogTitle>
          <DialogDescription>
            {review
              ? t(
                  'bots.teams.reviewDescription',
                  'Check the destination and permissions before deploying.'
                )
              : t(
                  'bots.teams.description',
                  'Choose a template or use Smart to suggest a setup for your goal.'
                )}
          </DialogDescription>
        </DialogHeader>
        {recovering ? (
          <p className="text-sm">
            {t(
              'bots.teams.resumeDescription',
              'Resume the deployment you confirmed on {{computer}}.',
              { computer: hostLabel }
            )}
          </p>
        ) : review ? (
          <BotTeamReviewPanel review={review} />
        ) : team ? (
          <BotTeamEditPanel
            team={team}
            project={project}
            members={members}
            menu={{ ...catalog, choices }}
            hostLabel={hostLabel}
            usableHost={Boolean(usableHost)}
            ready={Boolean(defaultAgent)}
            checking={busy === 'review'}
            onName={(name) => setTeam({ ...team, name })}
            onProject={chooseProject}
            onMember={(member) => setEdits({ ...edits, [member.id]: member })}
          />
        ) : (
          <BotTeamPresetPicker
            busy={busy === 'smart'}
            smartAvailable={Boolean(smartAgent && window.api.botDraft)}
            onPick={(preset, name) =>
              selectTeam({ preset, name, roles: BOT_TEAM_PRESETS[preset].roles })
            }
            onSuggest={(goal) => void suggest(goal)}
          />
        )}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            disabled={busy === 'deploy' || busy === 'review'}
            onClick={onClose}
          >
            {t('bots.teams.cancel', 'Cancel')}
          </Button>
          {recovering || (team && !recovery) ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              onClick={() => {
                setError(null)
                if (recovering) {
                  setRecovery(null)
                } else if (review) {
                  setReview(null)
                } else {
                  setTeam(null)
                }
              }}
            >
              {recovering
                ? t('bots.teams.chooseAnother', 'Choose another preset')
                : t('bots.teams.back', 'Back')}
            </Button>
          ) : null}
          {review || recovery ? (
            <Button type="button" disabled={busy !== null} onClick={() => void deploy()}>
              {busy === 'deploy'
                ? t('bots.teams.deploying', 'Deploying…')
                : recovery
                  ? t('bots.teams.resume', 'Resume deployment')
                  : t('bots.teams.deploy', 'Deploy')}
            </Button>
          ) : team ? (
            <Button
              type="button"
              disabled={!canReview || busy !== null}
              onClick={() => void prepare()}
            >
              {busy === 'review'
                ? t('bots.teams.reviewing', 'Checking…')
                : t('bots.teams.reviewAction', 'Review deployment')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
