import { readFile, stat, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Version, type ResolvedVersion } from '@xmcl/core'
import { z } from 'zod'
import { UserFacingError } from '../app/errors'
import { log } from '../app/logger'
import { resolveInside } from '../fs/safe-path'
import type { JobContext, JobRegistry } from '../jobs/job-registry'
import type { DataLayout } from '../persistence/layout'
import type { VersionManifestService } from './manifest'

export const ASSET_BASE_URL = 'https://resources.download.minecraft.net'

const AssetIndexSchema = z.object({
  objects: z.record(z.string(), z.object({ hash: z.string().regex(/^[0-9a-f]{40}$/), size: z.number().int().nonnegative() }))
})

interface PlannedFile {
  url: string
  destination: string
  sha1: string
  size: number
  label: string
}

const MARKER = '.velox-installed'

export class MinecraftInstaller {
  constructor(
    private readonly layout: DataLayout,
    private readonly manifest: VersionManifestService,
    private readonly jobs: JobRegistry,
    private readonly assetBaseUrl: string = ASSET_BASE_URL
  ) {}

  /** Parsed version (with inheritance and platform rules applied). Requires the version JSON on disk. */
  resolve(versionId: string): Promise<ResolvedVersion> {
    return Version.parse(this.layout.shared.root, versionId)
  }

  /**
   * Cheap launch-time check: marker present and every file exists with the expected size.
   * (Hash verification happens in install(), which is also what "repair" runs.)
   */
  async isInstalled(versionId: string): Promise<boolean> {
    try {
      await stat(join(this.versionDir(versionId), MARKER))
      const resolved = await this.resolve(versionId)
      const files = this.plannedBaseFiles(resolved)
      const index = files.find((f) => f.label.startsWith('Asset index'))
      if (!index) return false
      for (const f of files) {
        const info = await stat(f.destination).catch(() => null)
        if (!info?.isFile() || (f.size > 0 && info.size !== f.size)) return false
      }
      for (const f of await this.plannedAssets(index.destination)) {
        const info = await stat(f.destination).catch(() => null)
        if (!info?.isFile() || info.size !== f.size) return false
      }
      return true
    } catch {
      return false
    }
  }

  /** Install or fully verify/repair a version as a single job. Joins an in-flight install of the same version. */
  install(versionId: string): { id: string; done: Promise<void> } {
    return this.jobs.start(`mc:${versionId}`, `Minecraft ${versionId}`, (ctx) => this.run(ctx, versionId))
  }

  // ---------------------------------------------------------------------------------------------

  private versionDir(id: string): string {
    return resolveInside(this.layout.shared.versions, id)
  }

  private async run(ctx: JobContext, versionId: string): Promise<void> {
    ctx.setDetail('Fetching version metadata')
    const entry = await this.manifest.find(versionId)
    const jsonPath = join(this.versionDir(versionId), `${versionId}.json`)
    ctx.addExpected(0, 1)
    await ctx.download({ url: entry.url, destination: jsonPath, label: `${versionId}.json`, hash: { algorithm: 'sha1', hex: entry.sha1 } })

    const resolved = await this.resolve(versionId)
    const base = this.plannedBaseFiles(resolved)
    const indexFile = base.find((f) => f.label.startsWith('Asset index'))
    if (!indexFile) throw new UserFacingError(`Minecraft ${versionId} has no asset index and cannot be installed`)

    ctx.setDetail('Downloading game files')
    ctx.addExpected(base.reduce((n, f) => n + f.size, 0), base.length)
    const baseDownloads = base.map((f) => {
      const p = this.fetch(ctx, f)
      p.catch(() => {}) // failures are surfaced by the Promise.all below; avoid an unhandled-rejection window
      return p
    })

    // The index is needed to know which asset objects exist; the rest of the files download meanwhile.
    await baseDownloads[base.indexOf(indexFile)]
    const assets = await this.plannedAssets(indexFile.destination)
    ctx.addExpected(assets.reduce((n, f) => n + f.size, 0), assets.length)
    await Promise.all([...baseDownloads, ...assets.map((f) => this.fetch(ctx, f))])

    await mkdir(this.versionDir(versionId), { recursive: true })
    await writeFile(join(this.versionDir(versionId), MARKER), JSON.stringify({ installedAt: new Date().toISOString() }))
    log.info('minecraft.installed', { version: versionId, assets: assets.length, files: base.length })
  }

  private fetch(ctx: JobContext, f: PlannedFile): Promise<void> {
    return ctx.download({
      url: f.url,
      destination: f.destination,
      label: f.label,
      size: f.size > 0 ? f.size : undefined,
      hash: { algorithm: 'sha1', hex: f.sha1 }
    })
  }

  /** Client jar, libraries, asset index and logging config, with sizes/hashes from Mojang's metadata. */
  private plannedBaseFiles(v: ResolvedVersion): PlannedFile[] {
    const files = new Map<string, PlannedFile>()
    const add = (f: PlannedFile): void => void files.set(f.destination, f)

    const client = v.downloads.client
    if (!client) throw new UserFacingError(`Minecraft ${v.id} has no client download`)
    add({ url: client.url, destination: join(this.versionDir(v.id), `${v.id}.jar`), sha1: client.sha1, size: client.size, label: `Minecraft ${v.id} client` })

    for (const lib of v.libraries) {
      const d = lib.download
      if (!d.url) continue // not downloadable from Mojang; isInstalled() will notice if it is also absent
      add({ url: d.url, destination: resolveInside(this.layout.shared.libraries, d.path), sha1: d.sha1, size: d.size, label: lib.name })
    }

    if (v.assetIndex) {
      add({
        url: v.assetIndex.url,
        destination: resolveInside(this.layout.shared.assets, 'indexes', `${v.assetIndex.id}.json`),
        sha1: v.assetIndex.sha1,
        size: v.assetIndex.size,
        label: `Asset index ${v.assetIndex.id}`
      })
    }
    const log4j = v.logging?.client?.file
    if (log4j) {
      add({ url: log4j.url, destination: resolveInside(this.layout.shared.assets, 'log_configs', log4j.id), sha1: log4j.sha1, size: log4j.size, label: `Logging config ${log4j.id}` })
    }
    return [...files.values()]
  }

  private async plannedAssets(indexPath: string): Promise<PlannedFile[]> {
    const parsed = AssetIndexSchema.parse(JSON.parse(await readFile(indexPath, 'utf8')))
    const byHash = new Map<string, PlannedFile>()
    for (const { hash, size } of Object.values(parsed.objects)) {
      if (byHash.has(hash)) continue
      const prefix = hash.slice(0, 2)
      byHash.set(hash, {
        url: `${this.assetBaseUrl}/${prefix}/${hash}`,
        destination: resolveInside(this.layout.shared.assets, 'objects', prefix, hash),
        sha1: hash,
        size,
        label: `asset ${hash.slice(0, 8)}`
      })
    }
    return [...byHash.values()]
  }
}

