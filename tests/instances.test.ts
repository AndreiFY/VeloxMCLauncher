import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { instancePaths } from '../src/main/instances/instance-paths'
import { InstanceRepository } from '../src/main/instances/instance-repository'
import { openDatabase, type Database } from '../src/main/persistence/database'
import { createLayout, type DataLayout } from '../src/main/persistence/layout'
import { migrations } from '../src/main/persistence/migrations'

let dir: string
let layout: DataLayout
let db: Database
let busy = new Set<string>()
let repo: InstanceRepository
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'velox-inst-'))
  layout = createLayout(dir)
  db = openDatabase({ file: layout.database, backupDir: layout.backups, migrations })
  busy = new Set()
  repo = new InstanceRepository(db, layout, (id) => busy.has(id))
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

const input = { name: '  My Pack  ', minecraftVersion: '1.21.4', loader: 'fabric' as const }

describe('InstanceRepository', () => {
  it('creates a trimmed, uuid-keyed instance with the full directory tree', async () => {
    const i = await repo.create(input)
    expect(i.name).toBe('My Pack')
    const { gameDir } = instancePaths(layout, i.id)
    for (const d of ['mods', 'config', 'resourcepacks', 'shaderpacks', 'saves', 'screenshots']) {
      expect(existsSync(join(gameDir, d))).toBe(true)
    }
  })

  it('rejects invalid input', async () => {
    await expect(repo.create({ ...input, name: '   ' })).rejects.toThrow()
    await expect(repo.create({ ...input, name: 'a\u0000b' })).rejects.toThrow()
    await expect(repo.create({ ...input, minecraftVersion: '../../etc' })).rejects.toThrow()
    await expect(repo.create({ ...input, loader: 'evil' })).rejects.toThrow()
    expect(repo.list()).toHaveLength(0)
  })

  it('rename changes the record only, not the directory', async () => {
    const i = await repo.create(input)
    const before = instancePaths(layout, i.id).root
    expect(repo.rename(i.id, 'Other').name).toBe('Other')
    expect(existsSync(before)).toBe(true)
  })

  it('clones into an independent instance: later changes do not leak either way', async () => {
    const a = await repo.create(input)
    writeFileSync(join(instancePaths(layout, a.id).gameDir, 'mods', 'm.jar'), 'one')
    const b = await repo.clone(a.id, 'Copy')
    const bMod = join(instancePaths(layout, b.id).gameDir, 'mods', 'm.jar')
    expect(readFileSync(bMod, 'utf8')).toBe('one')
    writeFileSync(bMod, 'two')
    expect(readFileSync(join(instancePaths(layout, a.id).gameDir, 'mods', 'm.jar'), 'utf8')).toBe('one')
    expect(b.id).not.toBe(a.id)
    expect(b.minecraftVersion).toBe('1.21.4')
  })

  it('delete removes files and the row, leaving other instances untouched', async () => {
    const a = await repo.create(input)
    const b = await repo.create({ ...input, name: 'B' })
    await repo.delete(a.id)
    expect(existsSync(instancePaths(layout, a.id).root)).toBe(false)
    expect(existsSync(instancePaths(layout, b.id).root)).toBe(true)
    expect(repo.list().map((x) => x.id)).toEqual([b.id])
  })

  it('refuses to delete or clone a running instance', async () => {
    const a = await repo.create(input)
    busy.add(a.id)
    await expect(repo.delete(a.id)).rejects.toThrow(/Stop the game/)
    await expect(repo.clone(a.id, 'x')).rejects.toThrow(/Stop the game/)
    expect(existsSync(instancePaths(layout, a.id).root)).toBe(true)
  })

  it('rejects ids that are not UUIDs before touching the filesystem', () => {
    expect(() => instancePaths(layout, '../../..')).toThrow()
    expect(() => instancePaths(layout, 'abc')).toThrow()
  })

  it('throws for unknown instances', async () => {
    await expect(repo.delete('00000000-0000-4000-8000-000000000000')).rejects.toThrow(/not found/)
  })
})
