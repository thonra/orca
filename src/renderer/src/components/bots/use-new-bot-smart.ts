import { useCallback, useEffect, useRef, useState } from 'react'
import { runWithFinally } from '@/lib/run-with-finally'
import type { DraftConversationMessage } from '@/components/creation/DraftConversation'
import {
  draftConversationHistory,
  type DraftAgent,
  type DraftGenerationFailure
} from '../../../../shared/text-generation/draft-generation'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type {
  BotSmartDraftRequest,
  BotSmartProposal
} from '../../../../shared/bots/bot-smart-draft'

export function useNewBotSmart() {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState('')
  const [selectedAgent, setSelectedAgent] = useState<DraftAgent>()
  const [models, setModels] = useState<Partial<Record<DraftAgent, string>>>({})
  const [messages, setMessages] = useState<DraftConversationMessage[]>([])
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<DraftGenerationFailure['status'] | null>(null)
  const [stale, setStale] = useState(false)
  const active = useRef<string | null>(null)
  const revision = useRef(0)

  const abort = useCallback(() => {
    const id = active.current
    active.current = null
    if (id) {
      void window.api.botDraft?.cancel(id).catch(() => undefined)
    }
  }, [])
  useEffect(() => abort, [abort])

  const stop = () => {
    abort()
    setPending(false)
  }
  const changeOpen = (next: boolean) => {
    if (!next) {
      stop()
    }
    setOpen(next)
  }
  const reset = () => {
    changeOpen(false)
    setSource('')
    setMessages([])
    setSelectedAgent(undefined)
    setModels({})
    setFailure(null)
    setStale(false)
  }
  const edited = () => {
    revision.current++
  }
  const generate = async (
    agent: DraftAgent,
    model: string | undefined,
    currentDraft: BotSmartDraftRequest['currentDraft'],
    apply: (draft: BotSmartProposal) => void
  ) => {
    if (!source.trim() || active.current) {
      return
    }
    const requestId = createNonSecureContextUuid()
    const sentRevision = revision.current
    active.current = requestId
    setPending(true)
    setStale(false)
    setFailure(null)
    await runWithFinally(
      async () => {
        try {
          const result = await window.api.botDraft.generate({
            requestId,
            agent,
            model,
            source,
            currentDraft,
            history: draftConversationHistory(messages)
          })
          if (active.current !== requestId) {
            return
          }
          if (result.status !== 'ready') {
            setFailure(result.status)
            return
          }
          setMessages((previous) => [
            ...previous,
            { id: `${requestId}:user`, role: 'user', text: source.trim() },
            { id: `${requestId}:assistant`, role: 'assistant', text: result.reply }
          ])
          setSource('')
          if (result.draft) {
            if (sentRevision === revision.current) {
              apply(result.draft)
            } else {
              setStale(true)
            }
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

  return {
    open,
    changeOpen,
    source,
    changeSource: (text: string) => {
      setSource(text)
      setFailure(null)
    },
    messages,
    selectedAgent,
    setSelectedAgent,
    models,
    setModel: (agent: DraftAgent, model?: string) =>
      setModels((previous) => ({ ...previous, [agent]: model })),
    pending,
    failure,
    stale,
    stop,
    reset,
    edited,
    generate
  }
}
