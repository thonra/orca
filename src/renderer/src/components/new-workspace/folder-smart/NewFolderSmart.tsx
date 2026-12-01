import { useLayoutEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useCreationDraft } from '@/components/creation/use-creation-draft'
import { DraftConversationPanel } from '@/components/creation/DraftConversationPanel'
import type { DraftAgent } from '../../../../../shared/text-generation/draft-generation'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { sliceAtCodeUnitLimit } from '../../../../../shared/text/surrogate-safe-text-slice'
import {
  FOLDER_DRAFT_CHILD_LIMIT,
  FOLDER_DRAFT_NAME_LIMIT,
  FOLDER_DRAFT_REPO_LIMIT,
  type FolderDraftRequest,
  type FolderWorkspaceSuggestion
} from '../../../../../shared/folder-workspaces/folder-workspace-smart-draft'
import {
  folderDraftCatalog,
  resolveFolderDraftChildren,
  type FolderDraftChild,
  type FolderDraftLookupProblem,
  type FolderDraftRepository
} from './folder-draft-catalog'

type FolderDraftTarget = { projectGroupId: string; executionHostId: ExecutionHostId }

type Review = {
  target: FolderDraftTarget
  repositories: readonly FolderDraftRepository[]
  children: readonly FolderDraftChild[]
  name: string
  context: string
  apply: (
    target: FolderDraftTarget,
    patch: { name?: string; children: readonly FolderDraftChild[] }
  ) => void
}

export function NewFolderSmart({ review }: { review: Review }) {
  const t = useTranslate()
  const smart = useCreationDraft<
    Pick<FolderDraftRequest, 'currentDraft' | 'eligibleRepositories'>,
    FolderWorkspaceSuggestion
  >(window.api.folderDraft, t('projectGroupDraft.needsContext', 'What’s the ticket title or goal?'))
  const [feedback, setFeedback] = useState<{
    target: string
    problems: FolderDraftLookupProblem[]
  }>()
  const latest = useRef(review)
  const trigger = useRef<HTMLButtonElement>(null)
  const targetKey = JSON.stringify(review.target)
  const problems = feedback?.target === targetKey ? feedback.problems : []
  const intentKey = JSON.stringify([review.name, review.context, review.children])
  const edited = smart.edited

  useLayoutEffect(() => {
    latest.current = review
  }, [review])

  useLayoutEffect(() => {
    edited()
  }, [targetKey, intentKey, edited])

  const hide = () => {
    smart.changeOpen(false)
    trigger.current?.focus()
  }

  const send = (agent: DraftAgent, model?: string) => {
    const { target, name, context, repositories, children } = review
    const catalog = folderDraftCatalog(repositories).slice(0, FOLDER_DRAFT_REPO_LIMIT)
    setFeedback(undefined)
    void smart.generate(
      agent,
      model,
      {
        currentDraft: {
          name: sliceAtCodeUnitLimit(name, FOLDER_DRAFT_NAME_LIMIT),
          context: sliceAtCodeUnitLimit(context, 3000),
          children: children.slice(0, FOLDER_DRAFT_CHILD_LIMIT).flatMap((child) => {
            const repo = catalog.find(
              (entry) =>
                entry.repoId === child.repoId && entry.executionHostId === child.executionHostId
            )
            return repo
              ? [
                  {
                    repository: repo.label,
                    displayName: child.displayName
                      ? sliceAtCodeUnitLimit(child.displayName, FOLDER_DRAFT_NAME_LIMIT)
                      : undefined
                  }
                ]
              : []
          })
        },
        eligibleRepositories: catalog.map((repo) => repo.label)
      },
      (draft) => {
        const current = latest.current
        const suggestions = resolveFolderDraftChildren(
          draft.children,
          catalog,
          current.repositories
        )
        current.apply(target, { name: draft.name, children: suggestions.children })
        setFeedback({ target: targetKey, problems: suggestions.problems })
      }
    )
  }

  return (
    <Popover open={smart.open} onOpenChange={smart.changeOpen}>
      <PopoverTrigger asChild>
        <Button ref={trigger} type="button" size="sm" variant="outline">
          <Sparkles aria-hidden />
          {t('projectGroupDraft.open', 'Smart')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={24}
        tone="solid"
        wheelScroll
        className="w-80 max-w-[calc(100vw-2rem)] p-3 [&>aside]:border-0 [&>aside]:p-0"
        aria-label={t('projectGroupDraft.open', 'Smart')}
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <DraftConversationPanel
          smart={smart}
          placeholder={t('folderSmart.goal', 'What should this workspace contain?')}
          failureMessage={t(
            'folderSmart.failed',
            'Couldn’t draft a reply. Try again or edit the workspace manually.'
          )}
          onHide={hide}
          onDiscard={() => {
            smart.reset()
            setFeedback(undefined)
            trigger.current?.focus()
          }}
          discardLabel={t('folderSmart.resetChat', 'Reset conversation')}
          sendDraft={send}
          feedback={
            problems.length ? (
              <ul
                className="space-y-1 border-t border-border pt-2 text-xs text-muted-foreground"
                role="status"
              >
                {problems.map(({ repository, reason }) => (
                  <li key={repository}>
                    {reason === 'ambiguous'
                      ? t(
                          'folderSmart.repoAmbiguous',
                          'Several repositories match {{repository}}.',
                          { repository }
                        )
                      : t(
                          'folderSmart.repoUnavailable',
                          '{{repository}} is unavailable in this project group.',
                          { repository }
                        )}
                  </li>
                ))}
              </ul>
            ) : null
          }
        />
      </PopoverContent>
    </Popover>
  )
}
