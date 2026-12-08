import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { launch as xmclLaunch, type LaunchOption } from '@xmcl/core'
import type { Account } from '@shared/accounts'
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

/** The slice of the Microsoft service launching needs (kept narrow so launching stays testable). */
export interface MicrosoftCredentialProvider {
  getLaunchCredentials(accountId: string): Promise<{ accessToken: string; name: string; uuid: string }>
}

export interface LaunchDeps {
  layout: DataLayout
  instances: InstanceRepository
  accounts: AccountRepository
  settings: SettingsStore
  installer: MinecraftInstaller
  java: JavaService
  processes: GameProcessManager
  microsoft?: MicrosoftCredentialProvider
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
    if (account.type === 'microsoft' && account.needsSignIn) {
      throw new UserFacingError('Your Microsoft session expired. Sign in again on the Accounts page.')
    }

    this.d.processes.beginSession(instanceId)
    this.d.processes.setPhase(instanceId, 'preparing')
    void this.prepareAndStart(instance, account).catch((error: unknown) => {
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

  private async prepareAndStart(instance: Instance, account: Account): Promise<void> {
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

    // Credentials are obtained last, right before spawning, so the Minecraft token is as fresh as possible.
    const identity = await this.identityFor(account)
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
      gameProfile: { name: identity.name, id: identity.uuid.replace(/-/g, '') },
      accessToken: identity.accessToken,
      userType: identity.userType,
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

  private async identityFor(account: Account): Promise<{ name: string; uuid: string; accessToken: string; userType: 'mojang' | 'legacy' }> {
    if (account.type === 'offline') {
      // Offline profile: no Mojang session exists, so there is no real token.
      return { name: account.username, uuid: account.uuid, accessToken: '0', userType: 'legacy' }
    }
    if (!this.d.microsoft) throw new UserFacingError('Microsoft sign-in is not available')
    const creds = await this.d.microsoft.getLaunchCredentials(account.id)
    return { ...creds, userType: 'mojang' }
  }
}
