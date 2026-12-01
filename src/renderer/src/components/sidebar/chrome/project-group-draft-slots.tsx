import { createContext, useContext, type ReactNode } from 'react'

export const ProjectGroupDraftSlots = createContext<{
  trigger?: ReactNode
  pane?: ReactNode
  dismiss?: () => void
}>({})

export function ProjectGroupDraftTriggerSlot() {
  return useContext(ProjectGroupDraftSlots).trigger
}
