// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { translate } from '@/i18n/i18n'
import { TooltipProvider } from '@/components/ui/tooltip'
import { buildSettingsNavigationMetadata } from '../navigation/useSettingsNavigationMetadata'
import { buildSettingsPageRows, findSettingsPageRow } from '../navigation/settings-pages'
import { LOCAL_SETTINGS_HOST_SCOPE } from '../host-scope/settings-host-scope'
import { ActiveSettingsSectionProvider } from '../section-layout/SettingsSection'
// Loads the lazy chunk up front so the page settles without a timed wait.
import './settings-capability-section-renderers'
import { LazyActiveSettingsSections } from './settings-lazy-section-groups'
import type { SettingsRenderContext } from './settings-render-context'

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function desktopSections() {
  return buildSettingsNavigationMetadata({
    isMac: true,
    isWindows: false,
    isWebClient: false,
    isDev: true,
    isLinearConnected: true,
    mcpServersAvailable: true,
    skillsPageAvailable: true,
    floatingWorkspaceInSettings: true,
    repos: []
  })
}

it('gives every desktop section a sidebar page', () => {
  const sections = desktopSections()
  const rows = buildSettingsPageRows(sections)
  const unlisted = sections.map(({ id }) => id).filter((id) => !findSettingsPageRow(rows, id))
  // These two have their own sidebar entries outside the page list.
  expect(unlisted).toEqual(['setup-guide', 'project-settings'])
})

it('shows the Smart Suggestions controls on their page', async () => {
  const settings = getDefaultSettings('/home')
  useAppStore.setState({ settings })
  const fields = {
    model: {
      settings,
      activeSectionId: 'smart-suggestions',
      showDesktopOnlySettings: true,
      settingsHostScope: LOCAL_SETTINGS_HOST_SCOPE,
      runtimeEnvironments: []
    },
    navigation: {
      activePageSectionIds: ['smart-suggestions'],
      getSectionSearchEntries: () => []
    },
    view: { isSectionMounted: (id: string) => id === 'smart-suggestions' }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: inactive sections stop at their id, so this page reads only these fields.
  const context = fields as unknown as SettingsRenderContext
  render(
    <TooltipProvider>
      <ActiveSettingsSectionProvider value="smart-suggestions">
        <LazyActiveSettingsSections context={context} t={translate} />
      </ActiveSettingsSectionProvider>
    </TooltipProvider>
  )
  expect(await screen.findAllByRole('textbox')).not.toHaveLength(0)
  expect(document.querySelector('[data-settings-section]')?.id).toBe('smart-suggestions')
})
