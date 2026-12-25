import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'
import { createUIStore } from './ui-slice-test-harness'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  toast.dismiss()
})

it('tells the owner when a Bot sidebar placement was not saved', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const setBotProjectGroup = async () => {
    throw new Error("No handler registered for 'ui:setBotProjectGroup'")
  }
  vi.stubGlobal('window', { api: { ui: { setBotProjectGroup } } })

  createUIStore().getState().setBotProjectGroup({ hostId: 'local', id: 'bot-1' }, null)

  await vi.waitFor(() => expect(toast.getToasts()).toHaveLength(1))
})
