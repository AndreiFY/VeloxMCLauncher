import { app, shell } from 'electron'
import { handle } from './register'

export function registerAppHandlers(): void {
  handle('app:getInfo', () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform as 'win32' | 'darwin' | 'linux',
    arch: process.arch,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  }))

  // Input is already validated against the https allowlist by the contract schema.
  handle('app:openExternal', async (url) => {
    await shell.openExternal(url)
  })
}
