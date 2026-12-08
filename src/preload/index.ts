import { contextBridge, ipcRenderer } from 'electron'
import type { VeloxApi } from '@shared/ipc'

const api: VeloxApi = {
  app: {
    getInfo: () => ipcRenderer.invoke('app:getInfo'),
    openExternal: (url) => ipcRenderer.invoke('app:openExternal', url)
  }
}

contextBridge.exposeInMainWorld('velox', api)
