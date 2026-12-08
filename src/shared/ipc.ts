import { z } from 'zod'

/**
 * Single source of truth for renderer <-> main communication.
 * Every channel declares an input schema (validated in main) and an output schema.
 * The preload exposes one named method per channel; there is no generic invoke.
 */

export const AppInfoSchema = z.object({
  name: z.string(),
  version: z.string(),
  platform: z.enum(['win32', 'darwin', 'linux']),
  arch: z.string(),
  electron: z.string(),
  chrome: z.string(),
  node: z.string()
})
export type AppInfo = z.infer<typeof AppInfoSchema>

/** Only https URLs on this allowlist may be opened in the system browser. */
export const EXTERNAL_HOST_ALLOWLIST = [
  'modrinth.com',
  'curseforge.com',
  'minecraft.net',
  'microsoft.com',
  'github.com'
] as const

export const ExternalUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => isAllowedExternalUrl(value), 'URL is not an allowed https link')

export function isAllowedExternalUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false
  return EXTERNAL_HOST_ALLOWLIST.some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`)
  )
}

export const ipcContract = {
  'app:getInfo': { input: z.undefined(), output: AppInfoSchema },
  'app:openExternal': { input: ExternalUrlSchema, output: z.void() }
} as const

export type IpcChannel = keyof typeof ipcContract
export type IpcInput<C extends IpcChannel> = z.infer<(typeof ipcContract)[C]['input']>
export type IpcOutput<C extends IpcChannel> = z.infer<(typeof ipcContract)[C]['output']>

/** Typed API surface exposed on `window.velox`. */
export interface VeloxApi {
  app: {
    getInfo(): Promise<AppInfo>
    openExternal(url: string): Promise<void>
  }
}

/** Errors crossing IPC are reduced to this shape (no stack traces to the renderer). */
export interface IpcErrorPayload {
  code: 'VALIDATION' | 'FORBIDDEN' | 'INTERNAL'
  message: string
}
