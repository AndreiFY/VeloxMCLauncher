import { app, session, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { isAllowedExternalUrl } from '@shared/ipc'
import { log } from './logger'

const isDev = !app.isPackaged

/** Dev server origin is only trusted when not packaged. */
function devOrigin(): string | undefined {
  return isDev ? process.env['ELECTRON_RENDERER_URL'] : undefined
}

export function isTrustedUrl(url: string): boolean {
  if (url.startsWith('file://')) return true
  const dev = devOrigin()
  return dev !== undefined && url.startsWith(dev)
}

export function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url
  return typeof url === 'string' && isTrustedUrl(url)
}

const cspBase = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
]

/** Strict CSP. Dev additionally needs the Vite HMR websocket and inline styles for React refresh. */
export function contentSecurityPolicy(): string {
  const dev = devOrigin()
  if (!dev) return cspBase.join('; ')
  const ws = dev.replace(/^http/, 'ws')
  return cspBase
    .map((d) =>
      d.startsWith('connect-src') ? `connect-src 'self' ${dev} ${ws}` :
      d.startsWith('style-src') ? "style-src 'self' 'unsafe-inline'" :
      d.startsWith('script-src') ? "script-src 'self' 'unsafe-inline'" : d
    )
    .join('; ')
}

export function hardenSession(): void {
  const ses = session.defaultSession
  ses.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [contentSecurityPolicy()]
      }
    })
  })
  // Deny every permission request (camera, geolocation, notifications via web API, ...).
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
}

export function hardenWindow(win: BrowserWindow): void {
  const wc = win.webContents
  wc.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url)
    else log.warn('window.open_blocked', { url })
    return { action: 'deny' }
  })
  wc.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url)) {
      event.preventDefault()
      log.warn('navigation_blocked', { url })
    }
  })
  wc.on('will-attach-webview', (event) => event.preventDefault())
}
