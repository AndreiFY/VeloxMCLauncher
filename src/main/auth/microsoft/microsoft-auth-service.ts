import { randomUUID } from 'node:crypto'
import type { Account, SignInEvent, SignInStart } from '@shared/accounts'
import { UserFacingError } from '../../app/errors'
import { log } from '../../app/logger'
import type { AccountRepository } from '../../accounts/account-repository'
import type { SecretVault } from '../../persistence/secret-vault'
import { pollForToken, refreshTokens, startDeviceCode, type PollOptions } from './device-flow'
import type { MsEndpoints } from './endpoints'
import { MicrosoftAuthError } from './errors'
import type { AuthHttp } from './http'
import { authenticateMinecraft, type MinecraftSession } from './minecraft-auth'

export interface LaunchCredentials {
  accessToken: string
  /** Minecraft profile name and (dashed) UUID. */
  name: string
  uuid: string
}

export interface MicrosoftAuthDeps {
  http: AuthHttp
  endpoints: MsEndpoints
  vault: SecretVault
  accounts: AccountRepository
  /** Read at use time so changing the setting takes effect immediately. */
  getClientId: () => string | null
  now?: () => number
  poll?: Pick<PollOptions, 'sleep'>
}

/** Refresh slightly early so a token never expires while the game is starting. */
const EXPIRY_MARGIN_MS = 5 * 60 * 1000

const vaultKey = (uuid: string): string => `ms:refresh:${uuid}`

type Listener = (event: SignInEvent) => void

/**
 * Microsoft account lifecycle. Refresh tokens live only in the SecretVault; Minecraft access tokens only in
 * memory. Nothing secret is ever returned to the renderer.
 */
export class MicrosoftAuthService {
  private readonly sessions = new Map<string, AbortController>()
  private readonly cache = new Map<string, MinecraftSession & { accountId: string }>()
  private readonly inflight = new Map<string, Promise<LaunchCredentials>>()
  private readonly listeners = new Set<Listener>()
  private readonly now: () => number

  constructor(private readonly d: MicrosoftAuthDeps) {
    this.now = d.now ?? Date.now
  }

  onSignIn(l: Listener): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  private clientId(): string {
    const id = this.d.getClientId()
    if (!id) throw new MicrosoftAuthError('Microsoft sign-in is not configured. Enter your approved Azure application (client) ID in Settings first.', 'config')
    return id
  }

  /** Starts a device-code sign-in. Completion is reported through onSignIn events. */
  async begin(): Promise<SignInStart> {
    if (!this.d.vault.available) {
      throw new UserFacingError('Secure credential storage is not available on this system, so Microsoft accounts cannot be saved safely.')
    }
    const clientId = this.clientId()
    for (const c of this.sessions.values()) c.abort() // a new attempt replaces any previous one
    const code = await startDeviceCode(this.d.http, this.d.endpoints, clientId, this.now)
    const sessionId = randomUUID()
    const controller = new AbortController()
    this.sessions.set(sessionId, controller)
    void this.finish(sessionId, clientId, code, controller)
    return { sessionId, userCode: code.userCode, verificationUri: code.verificationUri, expiresAt: code.expiresAt }
  }

  cancel(sessionId: string): void {
    this.sessions.get(sessionId)?.abort()
  }

  private emit(event: SignInEvent): void {
    for (const l of this.listeners) l(event)
  }

  private async finish(sessionId: string, clientId: string, code: Awaited<ReturnType<typeof startDeviceCode>>, controller: AbortController): Promise<void> {
    try {
      const tokens = await pollForToken(this.d.http, this.d.endpoints, clientId, code, { signal: controller.signal, now: this.now, ...this.d.poll })
      if (!tokens.refreshToken) throw new MicrosoftAuthError('Microsoft did not return a refresh token, so this account could not be kept signed in.', 'service')
      const session = await authenticateMinecraft(this.d.http, this.d.endpoints, tokens.accessToken, this.now)
      await this.d.vault.set(vaultKey(session.profile.uuid), tokens.refreshToken) // secret first, metadata second
      const account = this.d.accounts.upsertMicrosoft({ uuid: session.profile.uuid, username: session.profile.name, skinUrl: session.profile.skinUrl })
      this.cache.set(account.id, { ...session, accountId: account.id })
      log.info('auth.microsoft_signed_in', { accountId: account.id })
      this.emit({ sessionId, status: 'success', message: null, account })
    } catch (error) {
      if (controller.signal.aborted) this.emit({ sessionId, status: 'cancelled', message: null, account: null })
      else {
        const message = error instanceof UserFacingError ? error.message : 'Sign-in failed unexpectedly. See the launcher log for details.'
        if (!(error instanceof UserFacingError)) log.error('auth.microsoft_signin_failed', { error: String(error) })
        else log.warn('auth.microsoft_signin_rejected', { kind: (error as MicrosoftAuthError).kind })
        this.emit({ sessionId, status: 'error', message, account: null })
      }
    } finally {
      this.sessions.delete(sessionId)
    }
  }

  /**
   * Fresh Minecraft credentials for launching. Uses the in-memory token while valid, otherwise refreshes
   * (single-flight per account). A rejected refresh token flags the account instead of deleting it.
   */
  getLaunchCredentials(accountId: string): Promise<LaunchCredentials> {
    const account = this.d.accounts.get(accountId)
    if (account.type !== 'microsoft') throw new UserFacingError('Not a Microsoft account')
    if (account.needsSignIn) throw new MicrosoftAuthError('Your Microsoft session expired. Sign in again on the Accounts page.', 'reauth')

    const cached = this.cache.get(accountId)
    if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > this.now()) {
      return Promise.resolve({ accessToken: cached.accessToken, name: cached.profile.name, uuid: cached.profile.uuid })
    }
    const running = this.inflight.get(accountId)
    if (running) return running
    const p = this.refresh(account).finally(() => this.inflight.delete(accountId))
    this.inflight.set(accountId, p)
    return p
  }

  private async refresh(account: Account): Promise<LaunchCredentials> {
    const key = vaultKey(account.uuid)
    const stored = await this.d.vault.get(key)
    if (!stored) {
      this.d.accounts.setNeedsSignIn(account.id, true)
      throw new MicrosoftAuthError('The saved Microsoft session for this account is missing. Sign in again.', 'reauth')
    }
    try {
      const tokens = await refreshTokens(this.d.http, this.d.endpoints, this.clientId(), stored)
      // Microsoft rotates refresh tokens: persist the new one BEFORE any further network step.
      if (tokens.refreshToken) await this.d.vault.set(key, tokens.refreshToken)
      const session = await authenticateMinecraft(this.d.http, this.d.endpoints, tokens.accessToken, this.now)
      if (session.profile.uuid !== account.uuid) throw new MicrosoftAuthError('This session belongs to a different Minecraft profile. Sign in again.', 'reauth')
      this.d.accounts.upsertMicrosoft({ uuid: account.uuid, username: session.profile.name, skinUrl: session.profile.skinUrl })
      this.cache.set(account.id, { ...session, accountId: account.id })
      return { accessToken: session.accessToken, name: session.profile.name, uuid: session.profile.uuid }
    } catch (error) {
      if (error instanceof MicrosoftAuthError && error.kind === 'reauth') {
        this.cache.delete(account.id)
        this.d.accounts.setNeedsSignIn(account.id, true)
      }
      throw error
    }
  }

  /** Sign out and remove: deletes the stored refresh token, the cached token and the account. */
  removeAccount(accountId: string): void {
    const account = this.d.accounts.get(accountId)
    if (account.type === 'microsoft') this.d.vault.delete(vaultKey(account.uuid))
    this.cache.delete(accountId)
    this.d.accounts.remove(accountId)
  }
}
