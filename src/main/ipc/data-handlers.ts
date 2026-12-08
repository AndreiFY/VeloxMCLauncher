import { BrowserWindow } from 'electron'
import { EVENT_CHANNELS } from '@shared/channels'
import type { Services } from '../services'
import { handle } from './register'

export function registerDataHandlers(s: Services): () => void {
  handle('settings:get', () => s.settings.get())
  handle('settings:update', (patch) => s.settings.update(patch))

  handle('downloads:list', () => s.downloads.list())
  handle('downloads:pause', (id) => s.downloads.pause(id))
  handle('downloads:resume', (id) => s.downloads.resume(id))
  handle('downloads:cancel', (id) => s.downloads.cancel(id))
  handle('downloads:retry', (id) => s.downloads.retry(id))
  handle('downloads:clearFinished', () => s.downloads.clearFinished())

  handle('instances:list', () => s.instances.list())
  handle('instances:create', (input) => s.instances.create(input))
  handle('instances:rename', ({ id, name }) => s.instances.rename(id, name))
  handle('instances:clone', ({ id, name }) => s.instances.clone(id, name))
  handle('instances:delete', (id) => s.instances.delete(id))

  // Push download progress to every window.
  return s.downloads.onChange((downloads) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(EVENT_CHANNELS.downloadsChanged, downloads)
    }
  })
}
