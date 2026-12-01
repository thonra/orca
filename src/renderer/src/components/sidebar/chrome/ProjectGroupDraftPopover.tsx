import { useMediaQuery } from '@/hooks/use-media-query'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { SmartDraftTrigger } from '@/components/creation/SmartDraftTrigger'
import { useDraftNativeSession } from '@/components/creation/use-draft-native-session'
import { DraftConversationPanel } from '@/components/creation/DraftConversationPanel'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { runWithFinally } from '@/lib/run-with-finally'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  projectGroupDraftSource,
  type ProjectGroupDraft,
  type ProjectGroupDraftResult
} from '../../../../../shared/project/groups/project-group-draft'
import {
  draftConversationHistory,
  type DraftAgent,
  type DraftWorkspace
} from '../../../../../shared/text-generation/draft-generation'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { BookmarkPage } from '../../../../../shared/project/bookmarks/bookmark-contract'
import type { DraftConversationMessage } from '@/components/creation/DraftConversation'

export function ProjectGroupDraftPopover({
  disabled,
  hostId,
  unavailableReason,
  captureDraft
}: {
  disabled: boolean
  hostId: ExecutionHostId
  unavailableReason?: string
  captureDraft: () => {
    currentDraft: ProjectGroupDraft
    apply: (draft: ProjectGroupDraft, links: BookmarkPage[]) => void
  }
}) {
  const t = useTranslate()
  const dock = useMediaQuery('(min-width: 68rem)')
  const reasonId = useId()
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState('')
  const [messages, setMessages] = useState<DraftConversationMessage[]>([])
  const [pendingLinks, setPendingLinks] = useState<BookmarkPage[]>([])
  const [models, setModels] = useState<Partial<Record<DraftAgent, string>>>({})
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Exclude<
    ProjectGroupDraftResult['status'],
    'ready' | 'needs-context'
  > | null>(null)
  const active = useRef<string | null>(null)
  const { nativeSession, clearNativeSession } = useDraftNativeSession(active)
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

  const stop = () => {
    cancel()
    setPending(false)
  }
  const changeOpen = (next: boolean) => {
    setOpen(next && !blocked)
    if (!next) {
      stop()
    }
  }

  const generate = async (
    agent: DraftAgent,
    model?: string,
    workspace?: DraftWorkspace
  ): Promise<void> => {
    const { generateDraft } = window.api.projectGroups
    if (!generateDraft || !source.trim() || active.current || blocked) {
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
    clearNativeSession()
    active.current = requestId
    setFailure(null)
    setPending(true)
    await runWithFinally(
      async () => {
        try {
          const result = await generateDraft({
            agent,
            model,
            workspace,
            requestId,
            source,
            history: draftConversationHistory(messages),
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

  const label = t('projectGroupDraft.open', 'Smart')
  return (
    <div className="space-y-1">
      <Popover open={open && !blocked} onOpenChange={changeOpen}>
        <PopoverAnchor asChild>
          <div>
            <PopoverTrigger asChild>
              <SmartDraftTrigger
                disabled={blocked}
                aria-describedby={unavailableReason ? reasonId : undefined}
              />
            </PopoverTrigger>
          </div>
        </PopoverAnchor>
        <PopoverContent
          aria-label={label}
          align={dock ? 'start' : 'center'}
          side={dock ? 'right' : 'bottom'}
          sideOffset={dock ? 32 : 8}
          collisionPadding={12}
          tone="solid"
          wheelScroll
          className="w-80 max-w-[calc(100vw-2rem)]"
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <DraftConversationPanel
            smart={{
              source,
              messages,
              pending,
              nativeSession,
              models,
              setModel: (agent, model) =>
                setModels((previous) => ({ ...previous, [agent]: model })),
              failure,
              stale: false,
              changeSource: (text) => {
                setSource(text)
                setFailure(null)
              },
              stop
            }}
            popup
            targetHost={hostId}
            failureMessage={t(
              'projectGroupDraft.generationFailed',
              'Couldn’t draft a reply. Try again or edit the group manually.'
            )}
            onHide={() => changeOpen(false)}
            sendDraft={(agent, model, workspace) => void generate(agent, model, workspace)}
          />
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
