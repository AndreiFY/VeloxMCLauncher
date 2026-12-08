import { chmod, mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { UserFacingError } from '../app/errors'
import { log } from '../app/logger'
import { isInside, resolveInside } from '../fs/safe-path'
import type { JobRegistry } from '../jobs/job-registry'
import type { JsonFetcher } from '../net/fetch-json'
import type { DataLayout } from '../persistence/layout'

export const RUNTIMES_URL = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json'

const Download = z.object({ sha1: z.string().regex(/^[0-9a-f]{40}$/), size: z.number().int().nonnegative(), url: z.url() })
const AllSchema = z.record(
  z.string(),
  z.record(z.string(), z.array(z.object({ manifest: Download, version: z.object({ name: z.string() }) })))
)
const FilesSchema = z.object({
  files: z.record(
    z.string(),
    z.object({
      type: z.enum(['file', 'directory', 'link']),
      executable: z.boolean().optional(),
      target: z.string().optional(),
      downloads: z.object({ raw: Download.optional() }).optional()
    })
  )
})

/** Mojang's platform key for the Java runtime catalogue, or null if Mojang ships no runtime for this machine. */
export function mojangPlatformKey(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string | null {
  const key = `${platform}-${arch}`
  const map: Record<string, string> = {
    'win32-x64': 'windows-x64',
    'win32-arm64': 'windows-arm64',
    'win32-ia32': 'windows-x86',
    'darwin-x64': 'mac-os',
    'darwin-arm64': 'mac-os-arm64',
    'linux-x64': 'linux',
    'linux-ia32': 'linux-i386'
  }
  return map[key] ?? null // e.g. linux-arm64: not provided by Mojang
}

const COMPONENT = /^[a-z0-9][a-z0-9-]{0,40}$/
const MARKER = '.velox-runtime'

/** Installs the exact Java runtime (component) a Minecraft version asks for, straight from Mojang. */
export class ManagedRuntimeInstaller {
  constructor(
    private readonly layout: DataLayout,
    private readonly jobs: JobRegistry,
    private readonly fetchJson: JsonFetcher,
    private readonly platformKey: string | null = mojangPlatformKey(),
    private readonly catalogueUrl: string = RUNTIMES_URL
  ) {}

  get supported(): boolean {
    return this.platformKey !== null
  }

  private root(component: string): string {
    if (!COMPONENT.test(component)) throw new UserFacingError(`Invalid Java runtime name: ${component}`)
    return resolveInside(this.layout.shared.runtimes, component)
  }

  /** Path to the java executable if the runtime is fully installed, else null. */
  async executable(component: string): Promise<string | null> {
    const root = this.root(component)
    if (!(await stat(join(root, MARKER)).catch(() => null))) return null
    const candidates = ['bin/java.exe', 'bin/java', 'jre.bundle/Contents/Home/bin/java']
    for (const rel of candidates) {
      if ((await stat(join(root, rel)).catch(() => null))?.isFile()) return join(root, rel)
    }
    return null
  }

  install(component: string): { id: string; done: Promise<void> } {
    return this.jobs.start(`java:${component}`, `Java runtime (${component})`, async (ctx) => {
      if (!this.platformKey) throw new UserFacingError('Mojang does not provide a Java runtime for this platform. Install Java manually and select it in Settings.')
      const root = this.root(component)
      ctx.setDetail('Fetching runtime catalogue')
      const catalogue = await this.fetchJson(this.catalogueUrl, AllSchema, { signal: ctx.signal })
      const entry = catalogue[this.platformKey]?.[component]?.[0]
      if (!entry) throw new UserFacingError(`Mojang has no "${component}" runtime for this platform`)
      const { files } = await this.fetchJson(entry.manifest.url, FilesSchema, { signal: ctx.signal })

      ctx.setDetail('Downloading Java runtime')
      const executables: string[] = []
      const links: { path: string; target: string }[] = []
      const downloads: Promise<void>[] = []
      for (const [rel, f] of Object.entries(files)) {
        const dest = resolveInside(root, rel) // every manifest path is confined to the runtime directory
        if (f.type === 'directory') await mkdir(dest, { recursive: true })
        else if (f.type === 'link') {
          if (f.target === undefined) continue
          if (!isInside(root, join(dirname(dest), f.target))) throw new Error(`Runtime link escapes its directory: ${rel}`)
          links.push({ path: dest, target: f.target })
        } else {
          const raw = f.downloads?.raw
          if (!raw) continue
          ctx.addExpected(raw.size, 1)
          if (f.executable) executables.push(dest)
          const p = ctx.download({ url: raw.url, destination: dest, label: rel, size: raw.size, hash: { algorithm: 'sha1', hex: raw.sha1 } })
          p.catch(() => {})
          downloads.push(p)
        }
      }
      await Promise.all(downloads)

      if (process.platform !== 'win32') {
        for (const path of executables) await chmod(path, 0o755)
        for (const l of links) {
          await mkdir(dirname(l.path), { recursive: true })
          await symlink(l.target, l.path).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EEXIST') throw e })
        }
      }
      await writeFile(join(root, MARKER), JSON.stringify({ version: entry.version.name, platform: this.platformKey }))
      log.info('java.runtime_installed', { component, version: entry.version.name })
    })
  }

  async installedVersionName(component: string): Promise<string | null> {
    try {
      return (JSON.parse(await readFile(join(this.root(component), MARKER), 'utf8')) as { version?: string }).version ?? null
    } catch {
      return null
    }
  }
}
