import { mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, DatabaseCorruptError } from '../src/main/persistence/database'
import { backupDatabase } from '../src/main/persistence/backup'
import { currentVersion, MigrationError, type Migration } from '../src/main/persistence/migrator'
import { migrations } from '../src/main/persistence/migrations'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'velox-db-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

const N = migrations.length
const opts = (m: readonly Migration[] = migrations) => ({ file: join(dir, 'a.db'), backupDir: join(dir, 'bk'), migrations: m })

describe('database', () => {
  it('creates schema at latest version', () => {
    const db = openDatabase(opts())
    expect(currentVersion(db)).toBe(migrations.length)
    expect(() => db.prepare('SELECT * FROM settings').all()).not.toThrow()
    db.close()
  })

  it('takes a backup before migrating an existing database and applies the new migration', () => {
    openDatabase(opts()).close()
    const v2: Migration = { version: N + 1, name: 'extra', up: (db) => db.exec('CREATE TABLE extra (a TEXT) STRICT') }
    const db = openDatabase(opts([...migrations, v2]))
    expect(currentVersion(db)).toBe(N + 1)
    expect(readdirSync(join(dir, 'bk')).some((f) => f.includes(`pre-migration-v${N}`))).toBe(true)
    db.close()
  })

  it('rolls back a failing migration and leaves the version unchanged', () => {
    openDatabase(opts()).close()
    const bad: Migration = { version: N + 1, name: 'bad', up: (db) => { db.exec('CREATE TABLE half (a TEXT)'); throw new Error('boom') } }
    expect(() => openDatabase(opts([...migrations, bad]))).toThrow(MigrationError)
    const db = openDatabase(opts())
    expect(currentVersion(db)).toBe(N)
    expect(() => db.prepare('SELECT * FROM half').all()).toThrow()
    db.close()
  })

  it('refuses a database newer than the launcher supports', () => {
    const v2: Migration = { version: N + 1, name: 'x', up: () => {} }
    openDatabase(opts([...migrations, v2])).close()
    expect(() => openDatabase(opts())).toThrow(/newer than this launcher/)
  })

  it('restores the newest good backup when the database is corrupt, keeping the corrupt file', () => {
    const db = openDatabase(opts())
    db.prepare("INSERT INTO settings VALUES ('java','{}',1)").run()
    backupDatabase(db, join(dir, 'bk'), 'manual')
    db.close()
    writeFileSync(join(dir, 'a.db'), Buffer.from('this is not a sqlite database at all, just garbage '.repeat(100)))
    const restored = openDatabase(opts())
    expect(restored.prepare('SELECT section FROM settings').all()).toEqual([{ section: 'java' }])
    restored.close()
    expect(readdirSync(dir).some((f) => f.includes('.corrupt-'))).toBe(true)
  })

  it('throws DatabaseCorruptError when corrupt and no backup exists', () => {
    writeFileSync(join(dir, 'a.db'), Buffer.from('garbage '.repeat(500)))
    expect(() => openDatabase(opts())).toThrow(DatabaseCorruptError)
    expect(existsSync(join(dir, 'a.db'))).toBe(true) // untouched
  })
})
