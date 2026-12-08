import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENT_CHANNELS } from '@shared/channels'
import type { VeloxApi } from '@shared/ipc'
import type { DownloadSnapshot } from '@shared/downloads'

// One explicit method per channel. The renderer can never choose a channel name.
const api: VeloxApi = {
  app: {
    getInfo: () => ipcRenderer.invoke('app:getInfo'),
    openExternal: (url) => ipcRenderer.invoke('app:openExternal', url)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch) => ipcRenderer.invoke('settings:update', patch)
  },
  downloads: {
    list: () => ipcRenderer.invoke('downloads:list'),
    pause: (id) => ipcRenderer.invoke('downloads:pause', id),
    resume: (id) => ipcRenderer.invoke('downloads:resume', id),
    cancel: (id) => ipcRenderer.invoke('downloads:cancel', id),
    retry: (id) => ipcRenderer.invoke('downloads:retry', id),
    clearFinished: () => ipcRenderer.invoke('downloads:clearFinished'),
    onChanged: (listener) => {
      // The IpcRendererEvent is never handed to the renderer.
      const wrapped = (_e: IpcRendererEvent, downloads: DownloadSnapshot[]): void => listener(downloads)
      ipcRenderer.on(EVENT_CHANNELS.downloadsChanged, wrapped)
      return () => ipcRenderer.removeListener(EVENT_CHANNELS.downloadsChanged, wrapped)
    }
  },
  instances: {
    list: () => ipcRenderer.invoke('instances:list'),
    create: (input) => ipcRenderer.invoke('instances:create', input),
    rename: (id, name) => ipcRenderer.invoke('instances:rename', { id, name }),
    clone: (id, name) => ipcRenderer.invoke('instances:clone', { id, name }),
    delete: (id) => ipcRenderer.invoke('instances:delete', id)
  }
}

contextBridge.exposeInMainWorld('velox', api)
