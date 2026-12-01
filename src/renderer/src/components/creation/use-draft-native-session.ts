import { useEffect, useState, type RefObject } from 'react'
import type { DraftNativeSession } from '../../../../shared/text-generation/draft-generation'

export function useDraftNativeSession(active: RefObject<string | null>) {
  const [session, setSession] = useState<DraftNativeSession>()
  useEffect(
    () =>
      window.api.onSmartDraftNativeSession?.((next) => {
        if (next.requestId === active.current) {
          setSession(next)
        }
      }),
    [active]
  )
  return { nativeSession: session, clearNativeSession: () => setSession(undefined) }
}
