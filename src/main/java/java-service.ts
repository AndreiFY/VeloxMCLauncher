import type { JavaInstall } from '@shared/java'
import { UserFacingError } from '../app/errors'
import { log } from '../app/logger'
import { detectSystemJava, probeJava } from './detect'
import type { ManagedRuntimeInstaller } from './runtime-installer'

export interface JavaRequirement {
  /** From the version JSON's javaVersion.majorVersion. */
  requiredMajor: number
  /** From the version JSON's javaVersion.component, e.g. "java-runtime-gamma". */
  component: string
  /** User-configured java executable (instance override, else global), or null for automatic. */
  configuredPath: string | null
}

export interface ResolvedJava {
  path: string
  major: number
  source: 'configured' | 'managed' | 'system'
}

/**
 * Picks the system Java for a requirement. Old Minecraft (Java 8 era) breaks on newer Java, so for
 * required <= 8 only Java 8 qualifies; otherwise the lowest Java that is >= required wins.
 */
export function chooseSystemJava(installs: readonly JavaInstall[], requiredMajor: number): JavaInstall | null {
  const ok = installs.filter((j) => (requiredMajor <= 8 ? j.major === 8 : j.major >= requiredMajor))
  return ok.sort((a, b) => a.major - b.major)[0] ?? null
}

export class JavaService {
  constructor(
    private readonly runtimes: ManagedRuntimeInstaller,
    private readonly detect: () => Promise<JavaInstall[]> = detectSystemJava
  ) {}

  /** System installations plus any managed runtimes already downloaded. */
  async list(knownComponents: readonly string[] = []): Promise<JavaInstall[]> {
    const system = await this.detect()
    const managed: JavaInstall[] = []
    for (const component of knownComponents) {
      const path = await this.runtimes.executable(component)
      const probe = path ? await probeJava(path) : null
      if (path && probe) managed.push({ path, major: probe.major, version: probe.version, vendor: probe.vendor, arch: probe.arch, source: 'managed' })
    }
    return [...managed, ...system]
  }

  /**
   * Order: user-configured path (must satisfy the requirement) -> Mojang's managed runtime
   * (downloaded if missing) -> a suitable system Java.
   * `onInstalling` is invoked before a managed runtime download starts.
   */
  async resolve(req: JavaRequirement, onInstalling?: () => void): Promise<ResolvedJava> {
    if (req.configuredPath) {
      const probe = await probeJava(req.configuredPath)
      if (!probe) throw new UserFacingError(`The configured Java (${req.configuredPath}) could not be run. Check the path in Settings or clear it for automatic selection.`)
      if (probe.major < req.requiredMajor) {
        throw new UserFacingError(`This Minecraft version needs Java ${req.requiredMajor} or newer, but the configured Java is ${probe.major}.`)
      }
      return { path: req.configuredPath, major: probe.major, source: 'configured' }
    }

    const existing = await this.managed(req.component)
    if (existing) return existing

    if (this.runtimes.supported) {
      onInstalling?.()
      await this.runtimes.install(req.component).done
      const installed = await this.managed(req.component)
      if (installed) return installed
      throw new UserFacingError('The Java runtime was downloaded but could not be started.')
    }

    const system = chooseSystemJava(await this.detect(), req.requiredMajor)
    if (system) {
      log.info('java.using_system', { path: system.path, major: system.major })
      return { path: system.path, major: system.major, source: 'system' }
    }
    throw new UserFacingError(`No suitable Java found. This Minecraft version needs Java ${req.requiredMajor}; install it and select it in Settings.`)
  }

  private async managed(component: string): Promise<ResolvedJava | null> {
    const path = await this.runtimes.executable(component)
    if (!path) return null
    const probe = await probeJava(path)
    return probe ? { path, major: probe.major, source: 'managed' } : null
  }
}
