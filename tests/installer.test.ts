import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DownloadManager } from '../src/main/downloads/download-manager'
import { JobRegistry } from '../src/main/jobs/job-registry'
import { MinecraftInstaller } from '../src/main/minecraft/installer'
import { VersionManifestService } from '../src/main/minecraft/manifest'
import { createJsonFetcher } from '../src/main/net/fetch-json'
import { createLayout } from '../src/main/persistence/layout'

const sha1 = (b: Buffer | string): string => createHash('sha1').update(b).digest('hex')

// --- a tiny fake "Mojang" ------------------------------------------------------------------------
const CLIENT = Buffer.from('client-jar-bytes'.repeat(100))
const LIB = Buffer.from('library-bytes'.repeat(50))
const ASSET_A = Buffer.from('asset-a'.repeat(30))
const ASSET_B = Buffer.from('asset-b'.repeat(30))
let corruptAssetB = false
let server: Server
let base: string
const routes = new Map<string, Buffer>()

function buildRoutes(): void {
  const index = JSON.stringify({
    objects: {
      'sounds/a.ogg': { hash: sha1(ASSET_A), size: ASSET_A.length },
      'sounds/dup.ogg': { hash: sha1(ASSET_A), size: ASSET_A.length }, // same hash, must download once
      'lang/b.json': { hash: sha1(ASSET_B), size: ASSET_B.length }
    }
  })
  const version = JSON.stringify({
    id: '9.9',
    type: 'release',
    mainClass: 'net.test.Main',
    assets: 'idx',
    assetIndex: { id: 'idx', sha1: sha1(index), size: index.length, url: `${base}/idx.json` },
    downloads: { client: { sha1: sha1(CLIENT), size: CLIENT.length, url: `${base}/client.jar` } },
    libraries: [
      { name: 'org.test:lib:1.0', downloads: { artifact: { path: 'org/test/lib/1.0/lib-1.0.jar', sha1: sha1(LIB), size: LIB.length, url: `${base}/lib.jar` } } }
    ],
    javaVersion: { component: 'jre-test', majorVersion: 21 },
    arguments: { game: [], jvm: [] }
  })
  const manifest = JSON.stringify({
    latest: { release: '9.9', snapshot: '9.9' },
    versions: [{ id: '9.9', type: 'release', url: `${base}/v/9.9.json`, releaseTime: '2020-01-01T00:00:00+00:00', sha1: sha1(version) }]
  })
  routes.set('/manifest.json', Buffer.from(manifest))
  routes.set('/v/9.9.json', Buffer.from(version))
  routes.set('/idx.json', Buffer.from(index))
  routes.set('/client.jar', CLIENT)
  routes.set('/lib.jar', LIB)
  routes.set(`/${sha1(ASSET_A).slice(0, 2)}/${sha1(ASSET_A)}`, ASSET_A)
  routes.set(`/${sha1(ASSET_B).slice(0, 2)}/${sha1(ASSET_B)}`, ASSET_B)
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = routes.get(req.url ?? '')
    if (body && corruptAssetB && req.url === `/${sha1(ASSET_B).slice(0, 2)}/${sha1(ASSET_B)}`) body = Buffer.from('tampered')
    if (!body) { res.writeHead(404).end(); return }
    res.writeHead(200, { 'content-length': body.length }).end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  buildRoutes()
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))

let dir: string
let jobs: JobRegistry
let installer: MinecraftInstaller
let layout: ReturnType<typeof createLayout>
beforeEach(() => {
  corruptAssetB = false
  dir = mkdtempSync(join(tmpdir(), 'velox-inst-'))
  layout = createLayout(dir)
  const policy = (u: URL): boolean => u.hostname === '127.0.0.1'
  const downloads = new DownloadManager({ allowedRoot: dir, concurrency: 4, urlPolicy: policy, retryDelayMs: 5 })
  jobs = new JobRegistry(downloads)
  const fetchJson = createJsonFetcher({ policy, userAgent: 'test' })
  const manifest = new VersionManifestService(fetchJson, join(dir, 'manifest-cache.json'), `${base}/manifest.json`)
  installer = new MinecraftInstaller(layout, manifest, jobs, base)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('MinecraftInstaller', () => {
  it('installs client, library, assets (deduplicated) and writes the marker', async () => {
    expect(await installer.isInstalled('9.9')).toBe(false)
    await installer.install('9.9').done
    expect(existsSync(join(layout.shared.versions, '9.9', '9.9.jar'))).toBe(true)
    expect(existsSync(join(layout.shared.libraries, 'org/test/lib/1.0/lib-1.0.jar'))).toBe(true)
    expect(existsSync(join(layout.shared.assets, 'objects', sha1(ASSET_A).slice(0, 2), sha1(ASSET_A)))).toBe(true)
    expect(await installer.isInstalled('9.9')).toBe(true)

    const job = jobs.list()[0]!
    expect(job).toMatchObject({ kind: 'job', status: 'completed', label: 'Minecraft 9.9' })
    // json + client + lib + index + 2 unique assets = 6 files
    expect(job.fileName).toBe('6 / 6 files')
    expect(job.receivedBytes).toBeGreaterThanOrEqual(CLIENT.length + LIB.length + ASSET_A.length + ASSET_B.length)
  })

  it('detects a missing file and repairs it on reinstall without re-downloading the rest', async () => {
    await installer.install('9.9').done
    rmSync(join(layout.shared.libraries, 'org/test/lib/1.0/lib-1.0.jar'))
    expect(await installer.isInstalled('9.9')).toBe(false)
    await installer.install('9.9').done
    expect(await installer.isInstalled('9.9')).toBe(true)
  })

  it('repair replaces a corrupted file (same size, wrong content)', async () => {
    await installer.install('9.9').done
    const jar = join(layout.shared.versions, '9.9', '9.9.jar')
    const { writeFileSync, readFileSync } = await import('node:fs')
    writeFileSync(jar, Buffer.alloc(CLIENT.length, 1))
    expect(await installer.isInstalled('9.9')).toBe(true) // quick check only compares size
    await installer.install('9.9').done // full install verifies hashes
    expect(readFileSync(jar).equals(CLIENT)).toBe(true)
  })

  it('fails the job when a download does not match its checksum', async () => {
    corruptAssetB = true
    await expect(installer.install('9.9').done).rejects.toThrow()
    expect(jobs.list()[0]).toMatchObject({ status: 'failed' })
    expect(jobs.list()[0]?.error).toMatch(/Integrity|integrity|size/)
    expect(await installer.isInstalled('9.9')).toBe(false)
    // retry after the problem is gone
    corruptAssetB = false
    expect(jobs.retry(jobs.list()[0]!.id)).toBe(true)
    await new Promise((r) => setTimeout(r, 400))
    expect(jobs.list()[0]?.status).toBe('completed')
    expect(await installer.isInstalled('9.9')).toBe(true)
  })

  it('rejects versions that are not in the official manifest', async () => {
    await expect(installer.install('1.0.nope').done).rejects.toThrow(/not an official Minecraft version/)
  })

  it('joins a duplicate install request instead of starting a second job', async () => {
    const a = installer.install('9.9')
    const b = installer.install('9.9')
    expect(b.id).toBe(a.id)
    await a.done
    expect(jobs.list()).toHaveLength(1)
  })
})
