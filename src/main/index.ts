import { join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import { log } from './app/logger'
import { hardenSession, hardenWindow } from './app/security'
import { registerAppHandlers } from './ipc/app-handlers'
import { registerDataHandlers } from './ipc/data-handlers'
import { electronSecretCrypto } from './persistence/safe-storage'
import { createServices, type Services } from './services'

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#0e1013',
    title: 'VeloxMC Launcher',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  })
  hardenWindow(win)
  win.once('ready-to-show', () => win.show())

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  let services: Services | null = null

  void app.whenReady().then(() => {
    hardenSession()
    try {
      services = createServices(app.getPath('userData'), electronSecretCrypto, app.getVersion())
    } catch (error) {
      // Never continue with a broken data store: tell the user and exit.
      log.error('startup.data_store_failed', { error: String(error) })
      dialog.showErrorBox('VeloxMC Launcher cannot start', `Your launcher data could not be opened.

${String(error)}`)
      app.exit(1)
      return
    }
    registerAppHandlers()
    registerDataHandlers(services)
    createWindow()
    log.info('app.ready', { version: app.getVersion(), platform: process.platform })
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('will-quit', () => services?.dispose())

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
