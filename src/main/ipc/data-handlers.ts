import { BrowserWindow } from 'electron'
import type { DownloadSnapshot } from '@shared/downloads'
import { EVENT_CHANNELS } from '@shared/channels'
import { UserFacingError } from '../app/errors'
import type { Services } from '../services'
import { handle } from './register'

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

export function registerDataHandlers(s: Services): () => void {
  handle('settings:get', () => s.settings.get())
  handle('settings:update', (patch) => s.settings.update(patch))

  // Downloads: single files and multi-step jobs are presented as one list.
  const merged = (): DownloadSnapshot[] => [...s.jobs.list(), ...s.downloads.list()]
  handle('downloads:list', merged)
  handle('downloads:pause', (id) => s.downloads.pause(id))
  handle('downloads:resume', (id) => s.downloads.resume(id))
  handle('downloads:cancel', (id) => s.jobs.cancel(id) || s.downloads.cancel(id))
  handle('downloads:retry', (id) => s.jobs.retry(id) || s.downloads.retry(id))
  handle('downloads:clearFinished', () => {
    s.jobs.clearFinished()
    s.downloads.clearFinished()
  })

  handle('instances:list', () => s.instances.list())
  handle('instances:create', async (input) => {
    if (input.loader !== 'vanilla') {
      throw new UserFacingError('Only vanilla instances can be created for now: mod loader installation is not implemented yet')
    }
    await s.manifest.find(input.minecraftVersion) // rejects ids that are not official Minecraft versions
    return s.instances.create(input)
  })
  handle('instances:rename', ({ id, name }) => s.instances.rename(id, name))
  handle('instances:clone', ({ id, name }) => s.instances.clone(id, name))
  handle('instances:delete', (id) => s.instances.delete(id))
  handle('instances:launch', (id) => s.launch.play(id))
  handle('instances:stop', (id) => s.launch.stop(id))
  handle('instances:repair', (id) => s.launch.repair(id))

  handle('launch:states', () => s.processes.list())
  handle('console:get', (id) => s.processes.getConsole(id))

  handle('versions:list', ({ refresh }) => s.manifest.list(refresh))
  handle('java:list', () => s.java.list())

  handle('accounts:list', () => s.accounts.list())
  handle('accounts:createOffline', (input) => s.accounts.createOffline(input))
  handle('accounts:setActive', (id) => s.accounts.setActive(id))
  handle('accounts:remove', (id) => s.microsoft.removeAccount(id)) // also deletes a Microsoft account's stored token
  handle('accounts:microsoftStart', () => s.microsoft.begin())
  handle('accounts:microsoftCancel', (id) => s.microsoft.cancel(id))
  handle('accounts:skin', (id) => s.skins.dataUrl(id))

  const offs = [
    s.downloads.onChange(() => broadcast(EVENT_CHANNELS.downloadsChanged, merged())),
    s.jobs.onChange(() => broadcast(EVENT_CHANNELS.downloadsChanged, merged())),
    s.microsoft.onSignIn((event) => broadcast(EVENT_CHANNELS.accountSignIn, event)),
    s.processes.onState((states) => broadcast(EVENT_CHANNELS.launchChanged, states)),
    s.processes.onLines((instanceId, lines) => broadcast(EVENT_CHANNELS.consoleLines, { instanceId, lines }))
  ]
  return () => offs.forEach((off) => off())
}
