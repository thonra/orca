// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { makeProjectGroup } from '../../components/sidebar/workspace-creation/folder/folder-workspace-composer-submit-fixtures'
import { createTestStore } from '../testing/app-store-test-fixture'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// The editor names the problem only when the host's own error reaches it.
it('hands a rejected project group edit back to callers that ask for it', async () => {
  vi.stubGlobal('api', {
    projectGroups: {
      update: vi.fn().mockRejectedValue(new Error('folder_workspace_path_missing'))
    }
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const store = createTestStore()
  const group = makeProjectGroup()
  store.setState({ projectGroups: [group] })
  const edit = (options?: { throwOnError: boolean }) =>
    store.getState().updateProjectGroup(group.id, { defaultWorkingDirectory: '/gone' }, options)

  await expect(edit({ throwOnError: true })).rejects.toThrow('folder_workspace_path_missing')
  await expect(edit()).resolves.toBe(false)
})
