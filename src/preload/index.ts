import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENT_CHANNELS } from '@shared/channels'
import type { VeloxApi } from '@shared/ipc'
import type { DownloadSnapshot } from '@shared/downloads'
import type { SignInEvent } from '@shared/accounts'
import type { ConsoleLines, LaunchState } from '@shared/launch'

/** The IpcRendererEvent is never handed to the renderer; returns an unsubscribe function. */
function subscribe<T>(channel: string, listener: (data: T) => void): () => void {
  const wrapped = (_e: IpcRendererEvent, data: T): void => listener(data)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.removeListener(channel, wrapped)
}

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
    onChanged: (listener) => subscribe<DownloadSnapshot[]>(EVENT_CHANNELS.downloadsChanged, listener)
  },
  instances: {
    list: () => ipcRenderer.invoke('instances:list'),
    create: (input) => ipcRenderer.invoke('instances:create', input),
    rename: (id, name) => ipcRenderer.invoke('instances:rename', { id, name }),
    clone: (id, name) => ipcRenderer.invoke('instances:clone', { id, name }),
    delete: (id) => ipcRenderer.invoke('instances:delete', id),
    launch: (id) => ipcRenderer.invoke('instances:launch', id),
    stop: (id) => ipcRenderer.invoke('instances:stop', id),
    repair: (id) => ipcRenderer.invoke('instances:repair', id)
  },
  launch: {
    states: () => ipcRenderer.invoke('launch:states'),
    onChanged: (listener) => subscribe<LaunchState[]>(EVENT_CHANNELS.launchChanged, listener),
    console: (instanceId) => ipcRenderer.invoke('console:get', instanceId),
    onConsoleLines: (listener) => subscribe<ConsoleLines>(EVENT_CHANNELS.consoleLines, listener)
  },
  versions: { list: (refresh) => ipcRenderer.invoke('versions:list', { refresh }) },
  java: { list: () => ipcRenderer.invoke('java:list') },
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    createOffline: (username) => ipcRenderer.invoke('accounts:createOffline', { username }),
    setActive: (id) => ipcRenderer.invoke('accounts:setActive', id),
    remove: (id) => ipcRenderer.invoke('accounts:remove', id),
    microsoftStart: () => ipcRenderer.invoke('accounts:microsoftStart'),
    microsoftCancel: (sessionId) => ipcRenderer.invoke('accounts:microsoftCancel', sessionId),
    onSignIn: (listener) => subscribe<SignInEvent>(EVENT_CHANNELS.accountSignIn, listener),
    skin: (id) => ipcRenderer.invoke('accounts:skin', id)
  }
}

contextBridge.exposeInMainWorld('velox', api)
