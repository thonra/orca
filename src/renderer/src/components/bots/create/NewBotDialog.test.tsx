// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { TooltipProvider } from '@/components/ui/tooltip'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { useAppStore } from '@/store'
import type { BotCreateParams } from '../../../../../shared/rpc-contract/bots-params'
import { refreshAvatarCapability } from '../avatars/avatar-generation-capability-store'
import { NewBotDialog } from './NewBotDialog'
import { NewBotPurposeField } from './NewBotPurposeField'

const createBot = vi.hoisted(() => vi.fn())

vi.mock('@/lib/bot-catalog', () => ({
  createBot,
  openBotHomeTab: async () => true,
  useHostBots: () => []
}))
vi.mock('../use-bot-agent-choices', () => ({
  useNewBotAgentMenu: () => ({ model: { state: 'loading' }, choices: ['codex'] })
}))

beforeEach(() => {
  createBot.mockReset().mockResolvedValue({ id: 'bot-1', name: 'Pebble', hostId: 'local' })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function DialogDraft(): React.JSX.Element {
  const [open, setOpen] = useState(true)
  return (
    <TooltipProvider>
      <button onClick={() => setOpen(true)}>Open new bot</button>
      <NewBotDialog open={open} onOpenChange={setOpen} />
    </TooltipProvider>
  )
}

async function openGenerate(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Change picture' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Generate', pressed: false }))
  return screen.findByRole('textbox', { name: 'Picture description' })
}

// Esc closes the description field, then the popover.
async function closePopover(): Promise<void> {
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Picture description' }), { key: 'Escape' })
  fireEvent.keyDown(screen.getByRole('button', { name: 'Generate', pressed: false }), {
    key: 'Escape'
  })
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull())
}

it.each(['Close', 'Create'])(
  'keeps a Generate prompt across popover closes and clears it after %s',
  async (action) => {
    vi.stubGlobal('api', {
      avatarGeneration: {
        capability: async () => ({ agents: [{ agent: 'codex', status: 'ready' }] })
      }
    })
    refreshAvatarCapability()
    render(<DialogDraft />)
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Pebble' } })

    fireEvent.change(await openGenerate(), { target: { value: 'a tiny violet robot gardener' } })
    await closePopover()
    expect(await openGenerate()).toHaveProperty('value', 'a tiny violet robot gardener')

    await closePopover()
    fireEvent.click(screen.getByRole('button', { name: action }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Open new bot' }))
    expect(await openGenerate()).toHaveProperty('value', '')
  }
)

it('marks a cleared box over an over-limit proposal purpose as the name marks a missing name', async () => {
  vi.stubGlobal('api', {})
  render(
    <TooltipProvider>
      <NewBotDialog
        open
        onOpenChange={() => {}}
        proposal={{ name: 'Pebble', purpose: 'x'.repeat(1250) }}
      />
    </TooltipProvider>
  )
  const identity = await screen.findByRole('textbox', { name: 'Identity' })
  fireEvent.change(identity, { target: { value: '' } })
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: /Create/ }))

  const [name, tooLong] = await screen.findAllByRole('alert')
  expect(tooLong.textContent).toBe('Too long · 1250/1000')
  expect(identity.getAttribute('aria-invalid')).toBe('true')
  expect(identity.getAttribute('aria-describedby')).toBe(tooLong.id)
  // Reads as the name's own reason line.
  expect(tooLong.className).toBe(name.className)
})

it('shows the count from 80% of the limit', () => {
  const field = (value: string) =>
    render(<NewBotPurposeField value={value} tooLong={false} sentLength={0} onChange={() => {}} />)
  field('x'.repeat(799))
  expect(screen.queryByText('799/1000')).toBeNull()
  cleanup()
  field('x'.repeat(800))
  expect(screen.getByText('800/1000')).toBeTruthy()
})

const failure = (code: string, message: string) =>
  new RuntimeRpcCallError({
    id: 'create',
    ok: false,
    error: { code, message },
    _meta: { runtimeId: 'runtime' }
  })

/** New bot with a Smart draft named Pebble applied. */
async function openSmartDraft(): Promise<HTMLElement> {
  const drafted = { name: 'Pebble', purpose: 'Watches releases.' }
  vi.stubGlobal('api', {
    avatarGeneration: { capability: async () => ({ agents: [] }) },
    botDraft: {
      generate: async () => ({ status: 'ready', reply: 'Drafted.', draft: drafted }),
      cancel: async () => {}
    }
  })
  useAppStore.setState({
    localDetectedAgentIdsByContext: { host: ['claude'] },
    ensureNativeDetectedAgents: async () => ['claude']
  })
  render(<DialogDraft />)
  fireEvent.click(await screen.findByRole('button', { name: 'Smart' }))
  fireEvent.change(await screen.findByLabelText('Message'), { target: { value: 'a release bot' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Pebble'))
  return screen.getByLabelText('Name')
}

const sentRequests = (): BotCreateParams[] => createBot.mock.calls.map(([, params]) => params)

it('keeps a Smart draft editable when its name is taken', async () => {
  const name = await openSmartDraft()
  createBot.mockRejectedValueOnce(failure('runtime_error', 'bot_name_taken'))
  fireEvent.click(screen.getByRole('button', { name: /Create/ }))

  await waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'))
  expect(name.closest('[inert]')).toBeNull()
  expect(document.activeElement).toBe(name)

  fireEvent.change(name, { target: { value: 'Pebble Two' } })
  fireEvent.click(screen.getByRole('button', { name: /Create/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const [refused, made] = sentRequests()
  expect(made).toMatchObject({ name: 'Pebble Two', seed: { purpose: 'Watches releases.' } })
  expect(made.smart?.requestId).not.toBe(refused.smart?.requestId)
})

it('retries the same Smart request while it is unknown whether the bot was made', async () => {
  const name = await openSmartDraft()
  createBot.mockRejectedValueOnce(failure('runtime_timeout', 'Timed out.'))
  fireEvent.click(screen.getByRole('button', { name: /Create/ }))

  const retry = await screen.findByRole('button', { name: 'Retry creation' })
  expect(name.closest('[inert]')).not.toBeNull()
  fireEvent.click(retry)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const [first, second] = sentRequests()
  expect(second).toEqual(first)
})

it('asks before Esc drops typed work, and not from an untouched form', async () => {
  vi.stubGlobal('api', {})
  const confirm = vi.fn(async () => false)
  render(
    <ConfirmationDialogContext.Provider value={confirm}>
      <DialogDraft />
    </ConfirmationDialogContext.Provider>
  )
  const name = await screen.findByLabelText('Name')
  fireEvent.change(name, { target: { value: 'Pebble' } })
  fireEvent.keyDown(name, { key: 'Escape' })
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
  expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Pebble')

  fireEvent.change(name, { target: { value: '' } })
  fireEvent.keyDown(name, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(confirm).toHaveBeenCalledOnce()
})
