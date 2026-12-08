import { join } from 'node:path'

/**
 * On-disk layout (hybrid storage):
 *  - `shared/` holds immutable, content-addressed data reused by every instance.
 *  - `instances/<uuid>/` holds all mutable per-instance data.
 *  - everything else is launcher state.
 */
export interface DataLayout {
  root: string
  database: string
  backups: string
  secrets: string
  logs: string
  downloadTmp: string
  shared: { root: string; versions: string; libraries: string; assets: string; runtimes: string }
  instances: string
}

export function createLayout(root: string): DataLayout {
  const shared = join(root, 'shared')
  return {
    root,
    database: join(root, 'veloxmc.db'),
    backups: join(root, 'backups'),
    secrets: join(root, 'secrets.json'),
    logs: join(root, 'logs'),
    downloadTmp: join(root, 'tmp'),
    shared: {
      root: shared,
      versions: join(shared, 'versions'),
      libraries: join(shared, 'libraries'),
      assets: join(shared, 'assets'),
      runtimes: join(shared, 'runtimes')
    },
    instances: join(root, 'instances')
  }
}
