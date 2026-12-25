import { useMemo } from 'react'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import {
  subscribeAppStoreKeys,
  useAppStoreFields,
  useAppStoreKey
} from '@/store/use-app-store-keys'
import type { BookmarkProjectIdentity } from '../../../../shared/project/bookmarks/bookmark-contract'
import {
  bookmarkProjectIdentities,
  followBookmarkProjects
} from '../../../../shared/project/bookmarks/bookmark-project-succession'
import { changeBookmarkLibrary, useBookmarkState } from './bookmark-state'

const catalogKeys = ['repos', 'projects', 'projectHostSetups'] as const
type Catalog = Pick<AppState, (typeof catalogKeys)[number]>

const currentProjects = (state: Catalog) => getProjectHostSetupProjectionFromState(state).projects

export function useBookmarkProjectIdentities(): BookmarkProjectIdentity[] {
  const projects = useAppStoreFields(catalogKeys, currentProjects)
  const repos = useAppStoreKey('repos')
  return useMemo(() => bookmarkProjectIdentities(projects, repos), [projects, repos])
}

/** Keeps Project Info with its project when the project's ID changes, on this computer or a paired host. */
export function followBookmarkProjectIdentities(): () => void {
  let saving = false
  const follow = (): void => {
    const { library, panel, pendingMutations } = useBookmarkState.getState()
    // Open information stays put while someone may be editing it.
    if (saving || !library?.information.length || pendingMutations || panel?.kind === 'info') {
      return
    }
    const state = useAppStore.getState()
    const projects = bookmarkProjectIdentities(currentProjects(state), state.repos)
    if (followBookmarkProjects(library.information, projects) !== library.information) {
      saving = true
      void changeBookmarkLibrary({ type: 'followProjects', projects }).then(
        () => {
          saving = false
          follow()
        },
        // Each failure rereads the library, so trying again here would loop. The next start retries.
        (error: unknown) =>
          console.error('[bookmarks] Could not keep Project Info with its project', error)
      )
    }
  }
  const stopCatalog = subscribeAppStoreKeys(catalogKeys, follow)
  const stopLibrary = useBookmarkState.subscribe(follow)
  return () => {
    stopCatalog()
    stopLibrary()
  }
}
