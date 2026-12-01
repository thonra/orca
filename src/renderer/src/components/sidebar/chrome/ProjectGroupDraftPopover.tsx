import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useAppStore } from '@/store'
import { readNativeDetectedAgents } from '@/store/slices/agent-inventory/local-detected-agent-store-state'
import { useTranslate } from '@/i18n/use-translate'
import { runWithFinally } from '@/lib/run-with-finally'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  PROJECT_GROUP_DRAFT_AGENTS,
  PROJECT_GROUP_CONVERSATION_WINDOW,
  projectGroupDraftSource,
  type ProjectGroupDraft,
  type ProjectGroupDraftAgent,
  type ProjectGroupDraftResult
} from '../../../../../shared/project/groups/project-group-draft'
import type { BookmarkPage } from '../../../../../shared/project/bookmarks/bookmark-contract'
import {
  ProjectGroupDraftConversation,
  type ProjectGroupConversationMessage
} from './ProjectGroupDraftConversation'

const agentNames: Record<ProjectGroupDraftAgent, string> = { codex: 'Codex', claude: 'Claude Code' }

export function ProjectGroupDraftPopover({
  disabled,
  unavailableReason,
  captureDraft
}: {
  disabled: boolean
  unavailableReason?: string
  captureDraft: () => {
    currentDraft: ProjectGroupDraft
    apply: (draft: ProjectGroupDraft, links: BookmarkPage[]) => void
  }
}) {
  const t = useTranslate()
  const agentId = useId()
  const reasonId = useId()
  const sourceRef = useRef<HTMLTextAreaElement>(null)
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState('')
  const [messages, setMessages] = useState<ProjectGroupConversationMessage[]>([])
  const [pendingLinks, setPendingLinks] = useState<BookmarkPage[]>([])
  const [selected, setSelected] = useState<ProjectGroupDraftAgent | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Exclude<
    ProjectGroupDraftResult['status'],
    'ready' | 'needs-context'
  > | null>(null)
  const active = useRef<string | null>(null)
  const detected = useAppStore(readNativeDetectedAgents)
  const ensureAgents = useAppStore((state) => state.ensureNativeDetectedAgents)
  const settings = useAppStore((state) => state.settings)
  const agents = PROJECT_GROUP_DRAFT_AGENTS.filter(
    (agent) => detected?.includes(agent) && !settings?.disabledTuiAgents?.includes(agent)
  )
  const preferred = agents.find((agent) => agent === (selected ?? settings?.defaultTuiAgent))
  const agent = preferred ?? agents[0]
  const cancel = useCallback(() => {
    const id = active.current
    if (id) {
      active.current = null
      void window.api.projectGroups.cancelDraft?.(id).catch(() => undefined)
    }
  }, [])

  const blocked = disabled || Boolean(unavailableReason)
  if (open && blocked) {
    setOpen(false)
    setPending(false)
  }
  useEffect(() => cancel, [cancel])
  useLayoutEffect(() => {
    if (blocked) {
      cancel()
    }
  }, [blocked, cancel])

  const changeOpen = (next: boolean): void => {
    setOpen(next)
    if (next) {
      void ensureAgents().catch(() => undefined)
    } else {
      cancel()
      setPending(false)
    }
  }

  const generate = async (): Promise<void> => {
    const { generateDraft } = window.api.projectGroups
    if (!agent || !generateDraft || !source.trim() || active.current || blocked) {
      return
    }
    const requestId = createNonSecureContextUuid()
    const { currentDraft, apply } = captureDraft()
    const newLinks = new Map(
      [...pendingLinks, ...projectGroupDraftSource(source).links].map((link) => [link.url, link])
    )
    const finishTurn = (reply: string, draft?: ProjectGroupDraft | null): void => {
      setMessages((previous) => [
        ...previous,
        { id: `${requestId}:user`, role: 'user', text: source.trim() },
        { id: `${requestId}:assistant`, role: 'assistant', text: reply }
      ])
      setSource('')
      const links = [...newLinks.values()]
      if (draft) {
        apply(draft, links)
      }
      setPendingLinks(draft ? [] : links)
    }
    active.current = requestId
    sourceRef.current?.focus()
    setFailure(null)
    setPending(true)
    await runWithFinally(
      async () => {
        try {
          const result = await generateDraft({
            agent,
            requestId,
            source,
            history: refinementHistory(messages),
            currentDraft
          })
          if (active.current !== requestId) {
            return
          }
          if (result.status === 'ready') {
            finishTurn(result.reply, result.draft)
          } else if (result.status === 'needs-context') {
            finishTurn(t('projectGroupDraft.needsContext', 'What’s the ticket title or goal?'))
          } else {
            setFailure(result.status)
          }
        } catch {
          if (active.current === requestId) {
            setFailure('failed')
          }
        }
      },
      () => {
        if (active.current === requestId) {
          active.current = null
          setPending(false)
        }
      }
    )
  }

  const failureCopy = {
    unavailable: t(
      'projectGroupDraft.agentUnavailable',
      'The selected agent is unavailable. Check its setup or choose another agent.'
    ),
    'timed-out': t(
      'projectGroupDraft.timedOut',
      'The agent ran out of time. Try generating the draft again.'
    ),
    canceled: t('projectGroupDraft.canceled', 'Generation was canceled.'),
    failed: t(
      'projectGroupDraft.generationFailed',
      'Couldn’t draft a reply. Try again or edit the group manually.'
    )
  }
  const label = t('projectGroupDraft.open', 'Smart')
  return (
    <div className="space-y-1">
      <Popover open={open && !blocked} onOpenChange={changeOpen}>
        <PopoverAnchor asChild>
          <div>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={blocked}
                aria-describedby={unavailableReason ? reasonId : undefined}
              >
                <Sparkles className="size-4" />
                {label}
              </Button>
            </PopoverTrigger>
          </div>
        </PopoverAnchor>
        <PopoverContent
          aria-label={label}
          align="start"
          side="right"
          sideOffset={32}
          tone="solid"
          wheelScroll
          className="w-80 max-w-[calc(100vw-2rem)]"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            sourceRef.current?.focus()
          }}
        >
          <div className="space-y-3 p-3">
            <ProjectGroupDraftConversation
              messages={messages}
              source={source}
              pending={pending}
              sourceRef={sourceRef}
              onSourceChange={(text) => {
                setSource(text)
                setFailure(null)
              }}
              onSend={() => void generate()}
            />
            {agent ? (
              <div className="space-y-1.5">
                <Label htmlFor={agentId}>
                  {t('projectGroupDraft.agent', 'Agent on this device')}
                </Label>
                <Select
                  value={agent}
                  disabled={pending}
                  onValueChange={(value) =>
                    setSelected(agents.find((entry) => entry === value) ?? null)
                  }
                >
                  <SelectTrigger id={agentId} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {agents.map((entry) => (
                      <SelectItem key={entry} value={entry}>
                        {agentNames[entry]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground" role="status">
                {detected === null
                  ? t('projectGroupDraft.checkingAgents', 'Checking for agents…')
                  : t(
                      'projectGroupDraft.noAgent',
                      'Install or enable Codex or Claude Code to generate a draft.'
                    )}
              </p>
            )}
            {failure ? (
              <p role="alert" className="text-xs text-destructive">
                {failureCopy[failure]}
              </p>
            ) : null}
            {pending ? (
              <p role="status" className="text-xs text-muted-foreground">
                {t('projectGroupDraft.generating', 'Thinking…')}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => changeOpen(false)}>
                {pending
                  ? t('projectGroupDraft.cancelGeneration', 'Cancel generation')
                  : t('projectGroupDraft.close', 'Close')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!agent || !source.trim() || pending}
                onClick={() => void generate()}
              >
                {failure
                  ? t('projectGroupDraft.retry', 'Try again')
                  : t('projectGroupDraft.send', 'Send')}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {unavailableReason ? (
        <p id={reasonId} className="text-xs text-muted-foreground">
          {unavailableReason}
        </p>
      ) : null}
    </div>
  )
}

function refinementHistory(messages: readonly ProjectGroupConversationMessage[]) {
  if (!messages.length) {
    return []
  }
  return [
    messages[0],
    ...messages
      .slice(Math.max(1, messages.length - PROJECT_GROUP_CONVERSATION_WINDOW + 1))
      .map(({ role, text }) => ({ role, text: text.slice(0, 1600) }))
  ]
}
