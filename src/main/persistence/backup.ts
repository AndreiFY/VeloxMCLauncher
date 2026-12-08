import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { log } from '../app/logger'

const PREFIX = 'veloxmc-'
const SUFFIX = '.db'

/** Consistent online snapshot via VACUUM INTO. Returns the backup path. */
export function backupDatabase(db: DatabaseSync, dir: string, tag: string): string {
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = join(dir, `${PREFIX}${tag.replace(/[^\w.-]/g, '_')}-${stamp}${SUFFIX}`)
  db.prepare('VACUUM INTO ?').run(file)
  log.info('db.backup_created', { file })
  return file
}

/** Backups sorted newest first (names embed an ISO timestamp, so lexical order == time order). */
export function listBackups(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((n) => n.startsWith(PREFIX) && n.endsWith(SUFFIX))
      .sort((a, b) => stampOf(b).localeCompare(stampOf(a)))
      .map((n) => join(dir, n))
  } catch {
    return []
  }
}

function stampOf(name: string): string {
  return name.slice(name.search(/\d{4}-\d{2}-\d{2}T/))
}

export function pruneBackups(dir: string, keep: number): void {
  for (const file of listBackups(dir).slice(keep)) {
    try {
      rmSync(file)
    } catch (error) {
      log.warn('db.backup_prune_failed', { file, error: String(error) })
    }
  }
}
