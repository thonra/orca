import { useCallback, useEffect, useRef, useState } from 'react'
import { useDraftNativeSession } from './use-draft-native-session'
import { runWithFinally } from '@/lib/run-with-finally'
import type { DraftConversationMessage } from './DraftConversation'
import {
  draftConversationHistory,
  type DraftAgent,
  type DraftGenerationRequest,
  type DraftGenerationFailure,
  type DraftWorkspace
} from '../../../../shared/text-generation/draft-generation'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'

type DraftTransport<Input extends object, Draft> = {
  generate: (
    request: DraftGenerationRequest & Input
  ) => Promise<
    | DraftGenerationFailure
    | { status: 'needs-context' }
    | { status: 'ready'; reply: string; draft: Draft | null }
  >
  cancel: (requestId: string) => Promise<void>
}

export function useCreationDraft<Input extends object, Draft>(
  api: DraftTransport<Input, Draft> | undefined,
  missingContextReply?: string
) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState('')
  const [models, setModels] = useState<Partial<Record<DraftAgent, string>>>({})
  const [messages, setMessages] = useState<DraftConversationMessage[]>([])
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<DraftGenerationFailure['status'] | null>(null)
  const [stale, setStale] = useState(false)
  const active = useRef<string | null>(null)
  const revision = useRef(0)
  const { nativeSession, clearNativeSession } = useDraftNativeSession(active)

  const abort = useCallback(() => {
    const id = active.current
    active.current = null
    if (id) {
      void api?.cancel(id).catch(() => undefined)
    }
  }, [api])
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
    setModels({})
    setFailure(null)
    setStale(false)
  }
  const edited = useCallback(() => {
    revision.current++
  }, [])
  const generate = async (
    agent: DraftAgent,
    model: string | undefined,
    input: Input | (() => Promise<Input>),
    apply: (draft: Draft) => void,
    workspace?: DraftWorkspace
  ) => {
    if (!api || !source.trim() || active.current) {
      return
    }
    const requestId = createNonSecureContextUuid()
    const sentRevision = revision.current
    clearNativeSession()
    active.current = requestId
    setPending(true)
    setStale(false)
    setFailure(null)
    await runWithFinally(
      async () => {
        try {
          const prepared = typeof input === 'function' ? await input() : input
          if (active.current !== requestId) {
            return
          }
          const result = await api.generate({
            requestId,
            agent,
            model,
            source,
            workspace,
            ...prepared,
            history: draftConversationHistory(messages)
          })
          if (active.current !== requestId) {
            return
          }
          if (result.status !== 'ready' && result.status !== 'needs-context') {
            setFailure(result.status)
            return
          }
          const reply = result.status === 'ready' ? result.reply : missingContextReply
          if (!reply) {
            setFailure('failed')
            return
          }
          setMessages((previous) => [
            ...previous,
            { id: `${requestId}:user`, role: 'user', text: source.trim() },
            { id: `${requestId}:assistant`, role: 'assistant', text: reply }
          ])
          setSource('')
          if (result.status === 'ready' && result.draft) {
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
    models,
    setModel: (agent: DraftAgent, model?: string) =>
      setModels((previous) => ({ ...previous, [agent]: model })),
    pending,
    nativeSession,
    failure,
    stale,
    stop,
    reset,
    edited,
    generate
  }
}
