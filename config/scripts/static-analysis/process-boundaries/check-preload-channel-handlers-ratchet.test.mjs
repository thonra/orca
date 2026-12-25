import { describe, expect, it } from 'vitest'
import { findUnhandledPreloadChannels } from './check-preload-channel-handlers-ratchet.mjs'

const CHANNELS = `
export const SHARED_CHANNEL = 'app:shared'
export const PORT = { open: 'port:open', close: 'port:close' } as const
export const UI_CHANNELS = ['ui:get', 'ui:setGroup'] as const
`

const PRELOAD = `
import { ipcRenderer } from 'electron'
import { PORT, SHARED_CHANNEL } from '../shared/channels'
export const api = {
  get: () => ipcRenderer.invoke('ui:get'),
  setGroup: (group) => ipcRenderer.invoke('ui:setGroup', group),
  shared: () => ipcRenderer.send(SHARED_CHANNEL),
  open: () => ipcRenderer.invoke(PORT.open),
  close: () => ipcRenderer.send(PORT.close),
  revert: () => ipcRenderer.invoke('git:revert'),
  copied: () => ipcRenderer.send('guest:copied')
}
export const subscribe = (ipc) => ipc.invoke('feed:subscribe')
`

const MAIN = `
import { ipcMain } from 'electron'
import { PORT, SHARED_CHANNEL, UI_CHANNELS } from '../shared/channels'
ipcMain.handle('ui:get', () => null)
ipcMain.handle('feed:subscribe', () => null)
ipcMain.handle('ui:setGroup', () => null)
ipcMain.on(SHARED_CHANNEL, () => {})
const { open } = PORT
const port = PORT
ipcMain.handle(open, () => null)
onPort(port.close, () => {})
for (const method of ['revert', 'commit']) ipcMain.handle(\`git:\${method}\`, () => null)
guest.on('ipc-message', (_event, channel) => channel === 'guest:copied' && copied())
registerLazyIpcHandleGroup(['ui:setGroup'], load)
const ACCESS = { 'ui:setGroup': 'write' }
`

function unhandled(main) {
  return findUnhandledPreloadChannels(
    new Map([
      ['src/shared/channels.ts', CHANNELS],
      ['src/preload/api.ts', PRELOAD],
      ['src/main/ipc.ts', main]
    ])
  )
}

describe('preload channels without a main-process handler', () => {
  it('accepts literal, constant, destructured, template and guest-message registrations', () => {
    expect(unhandled(MAIN)).toEqual([])
  })

  it.each([
    [
      'a channel that is only listed or described elsewhere',
      "ipcMain.handle('ui:setGroup', () => null)",
      'ui:setGroup'
    ],
    [
      'a call through a passed-in bridge',
      "ipcMain.handle('feed:subscribe', () => null)",
      'feed:subscribe'
    ],
    ['a constant channel', 'ipcMain.on(SHARED_CHANNEL, () => {})', 'app:shared'],
    ['an aliased channel', 'onPort(port.close, () => {})', 'port:close'],
    ['a destructured channel', 'ipcMain.handle(open, () => null)', 'port:open'],
    ['a templated channel', "'revert', ", 'git:revert']
  ])('reports %s once its handler is gone', (_form, handler, channel) => {
    expect(unhandled(MAIN.replace(handler, '')).map((request) => request.channel)).toEqual([
      channel
    ])
  })

  it('does not take removing a handler for registering one', () => {
    const main = MAIN.replace("ipcMain.handle('ui:setGroup', () => null)", '')
    expect(unhandled(`${main}\nipcMain.removeHandler('ui:setGroup')`)).toEqual([
      { file: 'src/preload/api.ts', line: 6, channel: 'ui:setGroup' }
    ])
  })
})
