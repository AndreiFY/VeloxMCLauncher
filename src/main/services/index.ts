import { join } from 'node:path'
import { AccountRepository } from '../accounts/account-repository'
import { AUTH_HOSTS, MS_ENDPOINTS } from '../auth/microsoft/endpoints'
import { createAuthHttp } from '../auth/microsoft/http'
import { MicrosoftAuthService } from '../auth/microsoft/microsoft-auth-service'
import { SkinService } from '../auth/microsoft/skin-service'
import { DownloadManager } from '../downloads/download-manager'
import { createUrlPolicy } from '../downloads/url-policy'
import { InstanceRepository } from '../instances/instance-repository'
import { JavaService } from '../java/java-service'
import { ManagedRuntimeInstaller } from '../java/runtime-installer'
import { JobRegistry } from '../jobs/job-registry'
import { GameProcessManager } from '../launch/process-manager'
import { LaunchService } from '../launch/launch-service'
import { MinecraftInstaller } from '../minecraft/installer'
import { VersionManifestService } from '../minecraft/manifest'
import { createJsonFetcher } from '../net/fetch-json'
import { openDatabase, type Database } from '../persistence/database'
import { createLayout, type DataLayout } from '../persistence/layout'
import { migrations } from '../persistence/migrations'
import { SecretVault, type SecretCrypto } from '../persistence/secret-vault'
import { SettingsStore } from '../persistence/settings-store'

export interface Services {
  layout: DataLayout
  db: Database
  settings: SettingsStore
  vault: SecretVault
  downloads: DownloadManager
  jobs: JobRegistry
  manifest: VersionManifestService
  installer: MinecraftInstaller
  java: JavaService
  accounts: AccountRepository
  microsoft: MicrosoftAuthService
  skins: SkinService
  instances: InstanceRepository
  processes: GameProcessManager
  launch: LaunchService
  dispose(): void
}

/** Composition root: the only place where concrete services are wired together. */
export function createServices(dataRoot: string, crypto: SecretCrypto, appVersion: string): Services {
  const layout = createLayout(dataRoot)
  const db = openDatabase({ file: layout.database, backupDir: layout.backups, migrations })
  const settings = new SettingsStore(db)
  const vault = new SecretVault(layout.secrets, crypto)

  const urlPolicy = createUrlPolicy()
  const downloads = new DownloadManager({ allowedRoot: layout.root, concurrency: settings.get().downloads.concurrency, urlPolicy })
  settings.onChange((s) => downloads.setConcurrency(s.downloads.concurrency))
  const jobs = new JobRegistry(downloads)

  const fetchJson = createJsonFetcher({ policy: urlPolicy, userAgent: `VeloxMCLauncher/${appVersion}` })
  const manifest = new VersionManifestService(fetchJson, join(layout.shared.root, 'version_manifest_v2.json'))
  const installer = new MinecraftInstaller(layout, manifest, jobs)
  const java = new JavaService(new ManagedRuntimeInstaller(layout, jobs, fetchJson))

  const processes = new GameProcessManager()
  const accounts = new AccountRepository(db)
  const authHttp = createAuthHttp({ policy: createUrlPolicy(AUTH_HOSTS), userAgent: `VeloxMCLauncher/${appVersion}` })
  const microsoft = new MicrosoftAuthService({
    http: authHttp,
    endpoints: MS_ENDPOINTS,
    vault,
    accounts,
    getClientId: () => settings.get().accounts.microsoftClientId
  })
  const skins = new SkinService(authHttp, accounts)
  // Running instances cannot be deleted or cloned.
  const instances = new InstanceRepository(db, layout, (id) => processes.isActive(id))
  const launch = new LaunchService({ layout, instances, accounts, settings, installer, java, processes, microsoft })

  return {
    layout, db, settings, vault, downloads, jobs, manifest, installer, java, accounts, microsoft, skins, instances, processes, launch,
    dispose: () => {
      processes.stopAll()
      db.close()
    }
  }
}
