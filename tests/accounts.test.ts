import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AccountRepository, offlineUuid } from '../src/main/accounts/account-repository'
import { openDatabase, type Database } from '../src/main/persistence/database'
import { migrations } from '../src/main/persistence/migrations'

let dir: string
let db: Database
let repo: AccountRepository
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'velox-acc-'))
  db = openDatabase({ file: join(dir, 'a.db'), backupDir: join(dir, 'bk'), migrations })
  repo = new AccountRepository(db)
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

describe('offlineUuid', () => {
  it('matches the well-known vanilla offline UUID for a name', () => {
    expect(offlineUuid('Notch')).toBe('b50ad385-829d-3141-a216-7e7d7539ba7f')
  })
  it('is a version-3 UUID', () => {
    expect(offlineUuid('Steve')[14]).toBe('3')
  })
})

describe('AccountRepository', () => {
  it('first account becomes active; later ones do not', () => {
    const a = repo.createOffline({ username: 'Alex_1' })
    const b = repo.createOffline({ username: 'Steve' })
    expect(a.active).toBe(true)
    expect(b.active).toBe(false)
    expect(a.type).toBe('offline')
    expect(repo.getActive()?.id).toBe(a.id)
  })
  it('switching keeps exactly one active account', () => {
    repo.createOffline({ username: 'Alex_1' })
    const b = repo.createOffline({ username: 'Steve' })
    repo.setActive(b.id)
    expect(repo.list().filter((x) => x.active).map((x) => x.username)).toEqual(['Steve'])
  })
  it('removing the active account promotes another', () => {
    const a = repo.createOffline({ username: 'Alex_1' })
    repo.createOffline({ username: 'Steve' })
    repo.remove(a.id)
    expect(repo.getActive()?.username).toBe('Steve')
    repo.remove(repo.getActive()!.id)
    expect(repo.getActive()).toBeNull()
  })
  it('validates usernames and rejects case-insensitive duplicates', () => {
    for (const bad of ['ab', 'has space', 'waytoolongusername_x', 'bad-char', '']) expect(() => repo.createOffline({ username: bad })).toThrow()
    repo.createOffline({ username: 'Steve' })
    expect(() => repo.createOffline({ username: 'STEVE' })).toThrow(/already exists/)
  })
})
