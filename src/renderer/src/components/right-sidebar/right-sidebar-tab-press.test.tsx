// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import RightSidebar from './RightSidebar'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function pressAgentsTab(position: 'side' | 'top', slip: { clientX: number; clientY: number }) {
  useAppStore.setState({
    settings: getDefaultSettings('/home'),
    rightSidebarOpen: true,
    rightSidebarTab: 'explorer',
    activityBarPosition: position
  })
  const { container } = render(<RightSidebar />)
  const tab = container.querySelector('[data-activity-item-id="vault"]')
  if (!tab) {
    throw new Error('The Agents tab is not on the activity bar')
  }
  const pointer = { isPrimary: true, button: 0, pointerId: 1 }
  act(() => {
    fireEvent.pointerDown(tab, { ...pointer, buttons: 1, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(tab, { ...pointer, buttons: 1, ...slip })
    fireEvent.pointerMove(tab, { ...pointer, buttons: 1, ...slip })
    fireEvent.pointerUp(tab, { ...pointer, buttons: 0, ...slip })
    fireEvent.click(tab)
    // A finished drag swallows clicks for a moment.
    vi.runOnlyPendingTimers()
  })
  return useAppStore.getState().rightSidebarTab
}

const right = { clientX: 12, clientY: 0 }
const down = { clientX: 0, clientY: 12 }

it.each([
  { position: 'side', acrossStrip: right, alongStrip: down },
  { position: 'top', acrossStrip: down, alongStrip: right }
] as const)(
  'selects a $position tab whose press slips off the strip, and drags along it',
  ({ position, acrossStrip, alongStrip }) => {
    expect(pressAgentsTab(position, acrossStrip)).toBe('vault')
    cleanup()
    expect(pressAgentsTab(position, alongStrip)).toBe('explorer')
  }
)
