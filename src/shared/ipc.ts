import { z } from 'zod'
import { CreateOfflineAccountSchema, AccountSchema, SignInStartSchema, type Account, type SignInEvent, type SignInStart } from './accounts'
import { DownloadSnapshotSchema, type DownloadSnapshot } from './downloads'
import { JavaInstallSchema, type JavaInstall } from './java'
import { ConsoleLinesSchema, LaunchStateSchema, type ConsoleLines, type LaunchState } from './launch'
import { VersionListSchema, type VersionList } from './versions'
import {
  CloneInstanceSchema,
  CreateInstanceSchema,
  InstanceIdSchema,
  InstanceSchema,
  RenameInstanceSchema,
  type Instance
} from './instances'
import { SettingsPatchSchema, SettingsSchema, type Settings, type SettingsPatch } from './settings'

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
  'aka.ms',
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
  'app:openExternal': { input: ExternalUrlSchema, output: z.void() },

  'settings:get': { input: z.undefined(), output: SettingsSchema },
  'settings:update': { input: SettingsPatchSchema, output: SettingsSchema },

  'downloads:list': { input: z.undefined(), output: z.array(DownloadSnapshotSchema) },
  'downloads:pause': { input: z.uuid(), output: z.boolean() },
  'downloads:resume': { input: z.uuid(), output: z.boolean() },
  'downloads:cancel': { input: z.uuid(), output: z.boolean() },
  'downloads:retry': { input: z.uuid(), output: z.boolean() },
  'downloads:clearFinished': { input: z.undefined(), output: z.void() },

  'instances:list': { input: z.undefined(), output: z.array(InstanceSchema) },
  'instances:create': { input: CreateInstanceSchema, output: InstanceSchema },
  'instances:rename': { input: RenameInstanceSchema, output: InstanceSchema },
  'instances:clone': { input: CloneInstanceSchema, output: InstanceSchema },
  'instances:delete': { input: InstanceIdSchema, output: z.void() },
  'instances:launch': { input: InstanceIdSchema, output: z.void() },
  'instances:stop': { input: InstanceIdSchema, output: z.void() },
  'instances:repair': { input: InstanceIdSchema, output: z.void() },

  'launch:states': { input: z.undefined(), output: z.array(LaunchStateSchema) },
  'console:get': { input: InstanceIdSchema, output: z.array(z.string()) },

  'versions:list': { input: z.object({ refresh: z.boolean().optional() }), output: VersionListSchema },
  'java:list': { input: z.undefined(), output: z.array(JavaInstallSchema) },

  'accounts:list': { input: z.undefined(), output: z.array(AccountSchema) },
  'accounts:createOffline': { input: CreateOfflineAccountSchema, output: AccountSchema },
  'accounts:setActive': { input: z.uuid(), output: z.void() },
  'accounts:remove': { input: z.uuid(), output: z.void() },
  'accounts:microsoftStart': { input: z.undefined(), output: SignInStartSchema },
  'accounts:microsoftCancel': { input: z.uuid(), output: z.void() },
  'accounts:skin': { input: z.uuid(), output: z.string().nullable() }
} as const

export { EVENT_CHANNELS } from './channels'

export type IpcChannel = keyof typeof ipcContract
export type IpcInput<C extends IpcChannel> = z.infer<(typeof ipcContract)[C]['input']>
export type IpcOutput<C extends IpcChannel> = z.infer<(typeof ipcContract)[C]['output']>

/** Typed API surface exposed on `window.velox`. */
export interface VeloxApi {
  app: {
    getInfo(): Promise<AppInfo>
    openExternal(url: string): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    update(patch: SettingsPatch): Promise<Settings>
  }
  downloads: {
    list(): Promise<DownloadSnapshot[]>
    pause(id: string): Promise<boolean>
    resume(id: string): Promise<boolean>
    cancel(id: string): Promise<boolean>
    retry(id: string): Promise<boolean>
    clearFinished(): Promise<void>
    /** Subscribe to updates; returns an unsubscribe function. */
    onChanged(listener: (downloads: DownloadSnapshot[]) => void): () => void
  }
  instances: {
    list(): Promise<Instance[]>
    create(input: { name: string; minecraftVersion: string; loader: Instance['loader']; loaderVersion?: string | null }): Promise<Instance>
    rename(id: string, name: string): Promise<Instance>
    clone(id: string, name: string): Promise<Instance>
    delete(id: string): Promise<void>
    launch(id: string): Promise<void>
    stop(id: string): Promise<void>
    /** Re-download and hash-verify every game file. Progress appears in Downloads. */
    repair(id: string): Promise<void>
  }
  launch: {
    states(): Promise<LaunchState[]>
    onChanged(listener: (states: LaunchState[]) => void): () => void
    console(instanceId: string): Promise<string[]>
    onConsoleLines(listener: (data: ConsoleLines) => void): () => void
  }
  versions: {
    list(refresh?: boolean): Promise<VersionList>
  }
  java: {
    list(): Promise<JavaInstall[]>
  }
  accounts: {
    list(): Promise<Account[]>
    createOffline(username: string): Promise<Account>
    setActive(id: string): Promise<void>
    remove(id: string): Promise<void>
    /** Begins a Microsoft device-code sign-in; the outcome arrives via onSignIn. */
    microsoftStart(): Promise<SignInStart>
    microsoftCancel(sessionId: string): Promise<void>
    onSignIn(listener: (event: SignInEvent) => void): () => void
    /** PNG data URL of the account's skin, or null when unavailable. */
    skin(id: string): Promise<string | null>
  }
}

/**
 * Errors crossing IPC are reduced to `"<CODE>: <message>"` (no stack traces to the renderer).
 * VALIDATION and USER messages are written by us and safe to display; INTERNAL is always generic.
 */
export type IpcErrorCode = 'VALIDATION' | 'FORBIDDEN' | 'USER' | 'INTERNAL'
