import { DownloadManager } from '../downloads/download-manager'
import { createUrlPolicy } from '../downloads/url-policy'
import { InstanceRepository } from '../instances/instance-repository'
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
  instances: InstanceRepository
  dispose(): void
}

/** Composition root: the only place where concrete services are wired together. */
export function createServices(dataRoot: string, crypto: SecretCrypto): Services {
  const layout = createLayout(dataRoot)
  const db = openDatabase({ file: layout.database, backupDir: layout.backups, migrations })
  const settings = new SettingsStore(db)
  const vault = new SecretVault(layout.secrets, crypto)

  const downloads = new DownloadManager({
    allowedRoot: layout.root,
    concurrency: settings.get().downloads.concurrency,
    urlPolicy: createUrlPolicy()
  })
  settings.onChange((s) => downloads.setConcurrency(s.downloads.concurrency))

  const instances = new InstanceRepository(db, layout)

  return {
    layout,
    db,
    settings,
    vault,
    downloads,
    instances,
    dispose: () => db.close()
  }
}
