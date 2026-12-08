import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../src/main/persistence/database'
import { migrations } from '../src/main/persistence/migrations'
import { SettingsStore } from '../src/main/persistence/settings-store'

let dir: string
let db: Database
let store: SettingsStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'velox-set-'))
  db = openDatabase({ file: join(dir, 'a.db'), backupDir: join(dir, 'bk'), migrations })
  store = new SettingsStore(db)
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

describe('SettingsStore', () => {
  it('defaults to the official brand colors', () => {
    const s = store.get()
    expect(s.appearance).toEqual({ accentPrimary: '#58D6FF', accentSecondary: '#9DEAFF' })
    expect(s.downloads.concurrency).toBe(8)
  })

  it('merges and persists patches, notifying listeners', () => {
    const seen: number[] = []
    store.onChange((s) => seen.push(s.java.maxRamMb))
    store.update({ java: { maxRamMb: 8192 } })
    expect(new SettingsStore(db).get().java).toMatchObject({ maxRamMb: 8192, minRamMb: 512 })
    expect(seen).toEqual([8192])
  })

  it('a patch never resets fields it does not mention', () => {
    store.update({ java: { minRamMb: 1000, jvmArgs: '-XX:+UseG1GC' } })
    store.update({ java: { maxRamMb: 2000 } })
    expect(store.get().java).toMatchObject({ minRamMb: 1000, maxRamMb: 2000, jvmArgs: '-XX:+UseG1GC' })
  })

  it('rejects invalid values and unknown keys without writing', () => {
    expect(() => store.update({ java: { maxRamMb: 'lots' } })).toThrow()
    expect(() => store.update({ java: { evil: 1 } })).toThrow()
    expect(() => store.update({ appearance: { accentPrimary: 'red' } })).toThrow()
    expect(() => store.update({ unknown: {} })).toThrow()
    expect(store.get().java.maxRamMb).toBe(4096)
  })

  it('enforces min <= max memory on the merged result', () => {
    expect(() => store.update({ java: { minRamMb: 8000 } })).toThrow(/Minimum memory/)
    store.update({ java: { minRamMb: 2000, maxRamMb: 3000 } })
    expect(() => store.update({ java: { maxRamMb: 1000 } })).toThrow()
  })

  it('falls back to defaults for an unreadable stored section', () => {
    db.prepare("INSERT INTO settings VALUES ('game','{not json',1)").run()
    expect(store.get().game.width).toBe(854)
  })
})
