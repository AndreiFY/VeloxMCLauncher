import type { DatabaseSync } from 'node:sqlite'
import { log } from '../app/logger'

export interface Migration {
  version: number
  name: string
  up(db: DatabaseSync): void
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MigrationError'
  }
}

export function currentVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
  return row.user_version
}

export function validateMigrations(migrations: readonly Migration[]): void {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) throw new MigrationError(`Migrations must be sequential from 1; got ${m.version} at index ${i}`)
  })
}

export function latestVersion(migrations: readonly Migration[]): number {
  return migrations.length
}

export function pendingMigrations(db: DatabaseSync, migrations: readonly Migration[]): Migration[] {
  validateMigrations(migrations)
  const current = currentVersion(db)
  if (current > latestVersion(migrations)) {
    throw new MigrationError(
      `Database schema v${current} is newer than this launcher supports (v${latestVersion(migrations)}). Update VeloxMC Launcher.`
    )
  }
  return migrations.filter((m) => m.version > current)
}

/** Applies each pending migration atomically; a failure rolls back that migration and stops. */
export function migrate(db: DatabaseSync, pending: readonly Migration[]): void {
  for (const m of pending) {
    db.exec('BEGIN IMMEDIATE')
    try {
      m.up(db)
      db.exec(`PRAGMA user_version = ${m.version}`)
      db.exec('COMMIT')
      log.info('db.migrated', { version: m.version, name: m.name })
    } catch (error) {
      db.exec('ROLLBACK')
      throw new MigrationError(`Migration ${m.version} (${m.name}) failed: ${String(error)}`)
    }
  }
}
