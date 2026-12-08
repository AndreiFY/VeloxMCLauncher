import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { log } from '../app/logger'
import { backupDatabase, listBackups, pruneBackups } from './backup'
import { currentVersion, migrate, pendingMigrations, type Migration } from './migrator'

export type Database = DatabaseSync

export class DatabaseCorruptError extends Error {
  constructor(file: string, detail: string) {
    super(`Database ${file} is corrupt and no usable backup exists: ${detail}`)
    this.name = 'DatabaseCorruptError'
  }
}

export interface OpenOptions {
  file: string
  backupDir: string
  migrations: readonly Migration[]
  keepBackups?: number
}

function integrityOk(db: DatabaseSync): string | null {
  try {
    const rows = db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[]
    return rows.length === 1 && rows[0]?.integrity_check === 'ok' ? null : rows.map((r) => r.integrity_check).join('; ')
  } catch (error) {
    return String(error)
  }
}

function openRaw(file: string): DatabaseSync {
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;')
  } catch (error) {
    db.close() // otherwise the handle stays open and locks the file on Windows
    throw error
  }
  return db
}

/** Moves a corrupt database (and WAL sidecars) aside so nothing is destroyed. */
function quarantine(file: string): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  for (const suffix of ['', '-wal', '-shm']) {
    if (existsSync(file + suffix)) renameSync(file + suffix, `${file}${suffix}.corrupt-${stamp}`)
  }
}

function restoreFromBackup(file: string, backupDir: string, detail: string): void {
  for (const backup of listBackups(backupDir)) {
    const probe = new DatabaseSync(backup, { readOnly: true })
    const bad = integrityOk(probe)
    probe.close()
    if (bad) {
      log.warn('db.backup_unusable', { backup, bad })
      continue
    }
    quarantine(file)
    copyFileSync(backup, file)
    log.error('db.restored_from_backup', { backup, reason: detail })
    return
  }
  throw new DatabaseCorruptError(file, detail)
}

/**
 * Opens (creating if needed) the application database, verifies integrity — restoring the newest
 * good backup if corrupt — takes a pre-migration backup, then applies pending migrations.
 */
export function openDatabase(opts: OpenOptions): Database {
  mkdirSync(dirname(opts.file), { recursive: true })
  const existed = existsSync(opts.file)

  let db: DatabaseSync | null = null
  let corruption: string | null = null
  try {
    db = openRaw(opts.file)
    if (existed) corruption = integrityOk(db)
  } catch (error) {
    // A file that is not a database at all fails on the first statement.
    if (!existed) throw error
    corruption = String(error)
  }
  if (corruption) {
    db?.close()
    log.error('db.corrupt', { file: opts.file, corruption })
    restoreFromBackup(opts.file, opts.backupDir, corruption)
    db = openRaw(opts.file)
  }
  if (!db) throw new Error('Database failed to open')

  try {
    const pending = pendingMigrations(db, opts.migrations)
    if (pending.length > 0) {
      if (currentVersion(db) > 0) backupDatabase(db, opts.backupDir, `pre-migration-v${currentVersion(db)}`)
      migrate(db, pending)
    }
    pruneBackups(opts.backupDir, opts.keepBackups ?? 10)
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

/** Run `fn` inside a transaction; commits on success, rolls back on throw. */
export function transaction<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function removeDatabaseFiles(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true })
}
