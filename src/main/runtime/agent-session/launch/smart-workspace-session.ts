// Owned by the draft request through provider shutdown, including a canceled startup.
const workspaceDraftSessions = new Set<string>()

export function registerSmartWorkspaceSession(sessionId: string): () => void {
  workspaceDraftSessions.add(sessionId)
  return () => {
    workspaceDraftSessions.delete(sessionId)
  }
}

export function isSmartWorkspaceSession(sessionId: string): boolean {
  return workspaceDraftSessions.has(sessionId)
}
