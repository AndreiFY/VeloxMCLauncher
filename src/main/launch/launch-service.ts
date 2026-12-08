import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { launch as xmclLaunch, type LaunchOption } from '@xmcl/core'
import type { Instance } from '@shared/instances'
import { UserFacingError } from '../app/errors'
import { log } from '../app/logger'
import type { AccountRepository } from '../accounts/account-repository'
import { instancePaths } from '../instances/instance-paths'
import type { InstanceRepository } from '../instances/instance-repository'
import type { JavaService } from '../java/java-service'
import type { MinecraftInstaller } from '../minecraft/installer'
import type { DataLayout } from '../persistence/layout'
import type { SettingsStore } from '../persistence/settings-store'
import { splitArgs } from './args'
import type { GameProcessManager } from './process-manager'

type LaunchFn = (options: LaunchOption) => Promise<ChildProcess>

export interface LaunchDeps {
  layout: DataLayout
  instances: InstanceRepository
  accounts: AccountRepository
  settings: SettingsStore
  installer: MinecraftInstaller
  java: JavaService
  processes: GameProcessManager
  /** Overridable for tests. */
  launchFn?: LaunchFn
}

export class LaunchService {
  private readonly launchFn: LaunchFn

  constructor(private readonly d: LaunchDeps) {
    this.launchFn = d.launchFn ?? xmclLaunch
  }

  /**
   * Validates synchronously (so the user gets an immediate, specific error), then prepares and starts the
   * game in the background. Progress and failures are reported through launch state events.
   */
  play(instanceId: string): void {
    const instance = this.d.instances.get(instanceId)
    if (instance.loader !== 'vanilla') {
      throw new UserFacingError(`${instance.loader} instances cannot be launched yet: mod loader installation is not implemented`)
    }
    if (this.d.processes.isActive(instanceId)) throw new UserFacingError('This instance is already running')
    const account = this.d.accounts.getActive()
    if (!account) throw new UserFacingError('Add an account first (Accounts page)')
    if (account.type !== 'offline') throw new UserFacingError('Microsoft accounts cannot be used for launching yet')

    this.d.processes.beginSession(instanceId)
    this.d.processes.setPhase(instanceId, 'preparing')
    void this.prepareAndStart(instance, account.username, account.uuid).catch((error: unknown) => {
      const message = error instanceof UserFacingError ? error.message : 'Could not start the game. See the console and launcher log for details.'
      if (!(error instanceof UserFacingError)) log.error('launch.failed', { instanceId, error: String(error) })
      this.d.processes.note(instanceId, `Launch failed: ${error instanceof Error ? error.message : String(error)}`)
      this.d.processes.setPhase(instanceId, 'failed', message)
    })
  }

  stop(instanceId: string): void {
    if (!this.d.processes.stop(instanceId)) throw new UserFacingError('This instance is not running')
  }

  /** Re-downloads and verifies every file (hash check). */
  repair(instanceId: string): void {
    const instance = this.d.instances.get(instanceId)
    if (this.d.processes.isActive(instanceId)) throw new UserFacingError('Stop the game before repairing this instance')
    void this.d.installer.install(instance.minecraftVersion).done.catch(() => {}) // outcome is visible in Downloads
  }

  private async prepareAndStart(instance: Instance, username: string, uuid: string): Promise<void> {
    const { processes, installer, java, settings, layout } = this.d
    const id = instance.id

    if (!(await installer.isInstalled(instance.minecraftVersion))) {
      processes.setPhase(id, 'installing', `Installing Minecraft ${instance.minecraftVersion}… (progress in Downloads)`)
      processes.note(id, `Installing Minecraft ${instance.minecraftVersion}`)
      await installer.install(instance.minecraftVersion).done
    }
    const version = await installer.resolve(instance.minecraftVersion)
    const s = settings.get()

    const resolvedJava = await java.resolve(
      { requiredMajor: version.javaVersion.majorVersion, component: version.javaVersion.component, configuredPath: s.java.path },
      () => {
        processes.setPhase(id, 'installing', `Downloading Java ${version.javaVersion.majorVersion}… (progress in Downloads)`)
        processes.note(id, `Downloading Java runtime ${version.javaVersion.component}`)
      }
    )
    processes.note(id, `Using Java ${resolvedJava.major} (${resolvedJava.source}): ${resolvedJava.path}`)

    processes.setPhase(id, 'starting')
    const paths = instancePaths(layout, id)
    let extraJVMArgs: string[]
    try {
      extraJVMArgs = splitArgs(s.java.jvmArgs)
    } catch (e) {
      throw new UserFacingError(`JVM arguments are invalid: ${(e as Error).message}`)
    }

    const child = await this.launchFn({
      gamePath: paths.gameDir,
      resourcePath: layout.shared.root, // shared, immutable: versions, libraries, assets
      nativeRoot: join(paths.root, 'natives'), // per instance: natives are extracted per launch
      javaPath: resolvedJava.path,
      version,
      gameProfile: { name: username, id: uuid.replace(/-/g, '') },
      accessToken: '0', // offline profile: no Mojang session exists
      userType: 'legacy',
      launcherName: 'VeloxMC',
      launcherBrand: 'VeloxMC Launcher',
      versionType: 'VeloxMC',
      minMemory: s.java.minRamMb,
      maxMemory: s.java.maxRamMb,
      extraJVMArgs,
      resolution: { width: s.game.width, height: s.game.height, fullscreen: s.game.fullscreen },
      extraExecOption: { windowsHide: true }
    })
    this.d.instances.markPlayed(id)
    log.info('game.started', { instanceId: id, version: instance.minecraftVersion, java: resolvedJava.major, pid: child.pid })
    processes.attach(id, child)
  }
}
