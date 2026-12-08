import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { CreateInstanceSchema, InstanceNameSchema, type CreateInstanceInput, type Instance } from '@shared/instances'
import { UserFacingError } from '../app/errors'
import { log } from '../app/logger'
import type { Database } from '../persistence/database'
import type { DataLayout } from '../persistence/layout'
import { GAME_SUBDIRS, instancePaths } from './instance-paths'

interface Row {
  id: string
  name: string
  minecraft_version: string
  loader: Instance['loader']
  loader_version: string | null
  created_at: number
  last_played_at: number | null
}

const toInstance = (r: Row): Instance => ({
  id: r.id,
  name: r.name,
  minecraftVersion: r.minecraft_version,
  loader: r.loader,
  loaderVersion: r.loader_version,
  createdAt: r.created_at,
  lastPlayedAt: r.last_played_at
})

export class InstanceNotFoundError extends UserFacingError {
  constructor(id: string) {
    super(`Instance not found: ${id}`)
    this.name = 'InstanceNotFoundError'
  }
}

/** Instances guarded from deletion/cloning while the game runs (wired up in Phase 3). */
export type BusyCheck = (id: string) => boolean

export class InstanceRepository {
  constructor(
    private readonly db: Database,
    private readonly layout: DataLayout,
    private readonly isBusy: BusyCheck = () => false
  ) {}

  list(): Instance[] {
    const rows = this.db.prepare('SELECT * FROM instances ORDER BY COALESCE(last_played_at, created_at) DESC').all() as unknown as Row[]
    return rows.map(toInstance)
  }

  get(id: string): Instance {
    const row = this.db.prepare('SELECT * FROM instances WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new InstanceNotFoundError(id)
    return toInstance(row)
  }

  /** Creates the DB row and the directory tree; rolls the row back if the filesystem step fails. */
  async create(input: unknown): Promise<Instance> {
    const data: CreateInstanceInput = CreateInstanceSchema.parse(input)
    const id = randomUUID()
    this.insert(id, data)
    try {
      await this.makeTree(id)
    } catch (error) {
      this.db.prepare('DELETE FROM instances WHERE id = ?').run(id)
      await rm(instancePaths(this.layout, id).root, { recursive: true, force: true }).catch(() => {})
      throw error
    }
    log.info('instance.created', { id })
    return this.get(id)
  }

  rename(id: string, name: unknown): Instance {
    const clean = InstanceNameSchema.parse(name)
    this.get(id)
    this.db.prepare('UPDATE instances SET name = ? WHERE id = ?').run(clean, id)
    return this.get(id)
  }

  /** Copies the whole game directory (mods, configs, saves…) into a fully independent instance. */
  async clone(id: string, name: unknown): Promise<Instance> {
    const clean = InstanceNameSchema.parse(name)
    const source = this.get(id)
    if (this.isBusy(id)) throw new UserFacingError('Stop the game before cloning this instance')
    const newId = randomUUID()
    this.insert(newId, {
      name: clean,
      minecraftVersion: source.minecraftVersion,
      loader: source.loader,
      loaderVersion: source.loaderVersion
    })
    try {
      await this.makeTree(newId)
      // verbatimSymlinks: copy links as links instead of following them out of the instance.
      await cp(instancePaths(this.layout, id).gameDir, instancePaths(this.layout, newId).gameDir, {
        recursive: true,
        verbatimSymlinks: true
      })
    } catch (error) {
      this.db.prepare('DELETE FROM instances WHERE id = ?').run(newId)
      await rm(instancePaths(this.layout, newId).root, { recursive: true, force: true }).catch(() => {})
      throw error
    }
    log.info('instance.cloned', { from: id, to: newId })
    return this.get(newId)
  }

  /** Removes files first; the row is only deleted once the directory is gone, so a failure is retryable. */
  async delete(id: string): Promise<void> {
    this.get(id)
    if (this.isBusy(id)) throw new UserFacingError('Stop the game before deleting this instance')
    await rm(instancePaths(this.layout, id).root, { recursive: true, force: true })
    this.db.prepare('DELETE FROM instances WHERE id = ?').run(id)
    log.info('instance.deleted', { id })
  }

  markPlayed(id: string): void {
    this.db.prepare('UPDATE instances SET last_played_at = ? WHERE id = ?').run(Date.now(), id)
  }

  private insert(id: string, data: CreateInstanceInput): void {
    this.db
      .prepare(
        'INSERT INTO instances (id, name, minecraft_version, loader, loader_version, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, data.name, data.minecraftVersion, data.loader, data.loaderVersion, Date.now())
  }

  private async makeTree(id: string): Promise<void> {
    const { gameDir } = instancePaths(this.layout, id)
    await mkdir(gameDir, { recursive: true })
    await Promise.all(GAME_SUBDIRS.map((d) => mkdir(join(gameDir, d), { recursive: true })))
  }
}
