import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { SignInEvent } from '../src/shared/accounts'
import { AccountRepository } from '../src/main/accounts/account-repository'
import { createUrlPolicy } from '../src/main/downloads/url-policy'
import { AUTH_HOSTS, type MsEndpoints } from '../src/main/auth/microsoft/endpoints'
import { createAuthHttp } from '../src/main/auth/microsoft/http'
import { MicrosoftAuthService } from '../src/main/auth/microsoft/microsoft-auth-service'
import { SkinService } from '../src/main/auth/microsoft/skin-service'
import { openDatabase, type Database } from '../src/main/persistence/database'
import { migrations } from '../src/main/persistence/migrations'
import { SecretVault, type SecretCrypto } from '../src/main/persistence/secret-vault'

// ---- a mock Microsoft / Xbox / Minecraft ------------------------------------------------------------
type Reply = [number, unknown]
interface Mock {
  pollQueue: Reply[]
  refreshReply: () => Reply
  xsts: () => Reply
  mcLogin: () => Reply
  entitlements: () => Reply
  profile: () => Reply
  skin: () => { status: number; body: Buffer }
}
const ok = (body: unknown): Reply => [200, body]
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)])
const UUID_RAW = '069a79f444e94726a5befca90e38aaf5'
const UUID = '069a79f4-44e9-4726-a5be-fca90e38aaf5'

let server: Server
let base: string
let mock: Mock
let calls: Record<string, number>
let seen: { form: Record<string, string>[]; json: Record<string, unknown>[]; auth: string[] }
let tokenCounter = 0
let refreshCounter = 0

const defaults = (): Mock => ({
  pollQueue: [[400, { error: 'authorization_pending' }], [400, { error: 'authorization_pending' }], ok({ access_token: 'MSA1', refresh_token: 'RT1', expires_in: 3600 })],
  refreshReply: () => ok({ access_token: `MSA-R${++refreshCounter}`, refresh_token: `RT-R${refreshCounter}`, expires_in: 3600 }),
  xsts: () => ok({ Token: 'XSTS', DisplayClaims: { xui: [{ uhs: 'UHS' }] } }),
  mcLogin: () => ok({ access_token: `MCTOKEN-${++tokenCounter}`, expires_in: 86400 }),
  entitlements: () => ok({ items: [{ name: 'game_minecraft' }, { name: 'product_minecraft' }] }),
  profile: () => ok({ id: UUID_RAW, name: 'Notch', skins: [{ state: 'INACTIVE', url: `${base}/old.png` }, { state: 'ACTIVE', url: `${base}/skin.png`, variant: 'CLASSIC' }] }),
  skin: () => ({ status: 200, body: PNG })
})

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const path = req.url ?? ''
    calls[path] = (calls[path] ?? 0) + 1
    const raw = await readBody(req)
    if (req.headers.authorization) seen.auth.push(`${path} ${req.headers.authorization}`)
    const reply = (r: Reply): void => { res.writeHead(r[0], { 'content-type': 'application/json' }).end(JSON.stringify(r[1])) }
    if (path === '/devicecode') return reply(ok({ device_code: 'DEVICECODE', user_code: 'ABCD-1234', verification_uri: 'https://www.microsoft.com/link', expires_in: 900, interval: 1 }))
    if (path === '/token') {
      const form = Object.fromEntries(new URLSearchParams(raw)) as Record<string, string>
      seen.form.push(form)
      if (form['grant_type'] === 'refresh_token') return reply(mock.refreshReply())
      return reply(mock.pollQueue.shift() ?? [400, { error: 'authorization_pending' }])
    }
    if (path === '/xbox') { seen.json.push(JSON.parse(raw)); return reply(ok({ Token: 'XBL', DisplayClaims: { xui: [{ uhs: 'UHS' }] } })) }
    if (path === '/xsts') { seen.json.push(JSON.parse(raw)); return reply(mock.xsts()) }
    if (path === '/mclogin') { seen.json.push(JSON.parse(raw)); return reply(mock.mcLogin()) }
    if (path === '/entitlements') return reply(mock.entitlements())
    if (path === '/profile') return reply(mock.profile())
    if (path === '/skin.png') { const s = mock.skin(); res.writeHead(s.status).end(s.body); return }
    res.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))

const fakeCrypto = (available = true): SecretCrypto => ({
  isAvailable: () => available,
  encrypt: async (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
  decrypt: async (b) => ({ plain: Buffer.from([...b].map((x) => x ^ 0x5a)).toString(), reEncrypt: false })
})

let dir: string
let db: Database
let accounts: AccountRepository
let vault: SecretVault
let now: number
let sleeps: number[]
let clientId: string | null
let service: MicrosoftAuthService
let http: ReturnType<typeof createAuthHttp>

function makeService(available = true): void {
  const endpoints: MsEndpoints = {
    deviceCode: `${base}/devicecode`, token: `${base}/token`, xboxUser: `${base}/xbox`, xsts: `${base}/xsts`,
    minecraftLogin: `${base}/mclogin`, entitlements: `${base}/entitlements`, profile: `${base}/profile`
  }
  vault = new SecretVault(join(dir, 'secrets.json'), fakeCrypto(available))
  http = createAuthHttp({ policy: (u) => u.hostname === '127.0.0.1', userAgent: 'test' })
  service = new MicrosoftAuthService({
    http, endpoints, vault, accounts, getClientId: () => clientId, now: () => now,
    poll: { sleep: async (ms) => { sleeps.push(ms) } }
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'velox-ms-'))
  db = openDatabase({ file: join(dir, 'a.db'), backupDir: join(dir, 'bk'), migrations })
  accounts = new AccountRepository(db)
  mock = defaults()
  calls = {}
  seen = { form: [], json: [], auth: [] }
  tokenCounter = 0
  refreshCounter = 0
  now = 1_000_000
  sleeps = []
  clientId = '11111111-2222-3333-4444-555555555555'
  makeService()
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

/** Starts a sign-in and resolves with its terminal event. */
async function signIn(): Promise<SignInEvent> {
  const done = new Promise<SignInEvent>((resolve) => {
    const off = service.onSignIn((e) => { if (e.status !== 'pending') { off(); resolve(e) } })
  })
  await service.begin()
  return done
}

describe('sign-in', () => {
  it('completes the whole chain, stores the refresh token only in the vault, and creates the account', async () => {
    const finished = new Promise<SignInEvent>((resolve) => { const off = service.onSignIn((e) => { off(); resolve(e) }) })
    const start = await service.begin()
    expect(start).toMatchObject({ userCode: 'ABCD-1234', verificationUri: 'https://www.microsoft.com/link' })
    expect(JSON.stringify(start)).not.toContain('DEVICECODE') // the device_code never leaves the main process
    await finished
    const list = accounts.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ type: 'microsoft', username: 'Notch', uuid: UUID, active: true, needsSignIn: false, hasSkin: true })
    expect(await vault.get(`ms:refresh:${UUID}`)).toBe('RT1')

    // Wire format checks against the documented contract.
    expect(seen.form[0]).toMatchObject({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: 'DEVICECODE' })
    expect((seen.json[0] as { Properties: { RpsTicket: string } }).Properties.RpsTicket).toBe('d=MSA1')
    expect((seen.json[1] as { RelyingParty: string; Properties: { SandboxId: string } }).RelyingParty).toBe('rp://api.minecraftservices.com/')
    expect(seen.json[2]).toEqual({ identityToken: 'XBL3.0 x=UHS;XSTS' })
    expect(seen.auth.some((a) => a.startsWith('/entitlements Bearer MCTOKEN-'))).toBe(true)

    // No secret anywhere in SQLite or in the vault file in plaintext.
    const dump = JSON.stringify(db.prepare('SELECT * FROM accounts').all()) + JSON.stringify(db.prepare('SELECT * FROM settings').all())
    for (const secret of ['RT1', 'MSA1', 'MCTOKEN', 'XSTS']) expect(dump).not.toContain(secret)
    expect(readFileSync(join(dir, 'secrets.json'), 'utf8')).not.toContain('RT1')
  })

  it('emits a success event carrying the account (and no tokens)', async () => {
    const e = await signIn()
    expect(e.status).toBe('success')
    expect(e.account?.username).toBe('Notch')
    expect(JSON.stringify(e)).not.toMatch(/RT1|MSA1|MCTOKEN/)
  })

  it('backs off by 5s on slow_down (RFC 8628)', async () => {
    mock.pollQueue = [[400, { error: 'authorization_pending' }], [400, { error: 'slow_down' }], ok({ access_token: 'MSA1', refresh_token: 'RT1', expires_in: 3600 })]
    expect((await signIn()).status).toBe('success')
    expect(sleeps).toEqual([1000, 1000, 6000])
  })

  it.each([
    [{ error: 'authorization_declined' }, /declined/],
    [{ error: 'expired_token' }, /expired/]
  ])('reports %j without creating an account', async (body, message) => {
    mock.pollQueue = [[400, body]]
    const e = await signIn()
    expect(e).toMatchObject({ status: 'error' })
    expect(e.message).toMatch(message)
    expect(accounts.list()).toHaveLength(0)
  })

  it.each([
    [2148916233, /no Xbox profile/],
    [2148916238, /child account/],
    [2148916235, /country or region/],
    [2148916227, /banned/]
  ])('explains XSTS error %i', async (xerr, message) => {
    mock.xsts = () => [401, { Identity: '0', XErr: xerr, Message: '', Redirect: '' }]
    const e = await signIn()
    expect(e.status).toBe('error')
    expect(e.message).toMatch(message)
    expect(accounts.list()).toHaveLength(0)
  })

  it('tells the developer when the application ID is not approved by Mojang (403)', async () => {
    mock.mcLogin = () => [403, { path: '/authentication/login_with_xbox', error: 'Forbidden', errorMessage: 'Invalid app registration' }]
    const e = await signIn()
    expect(e.message).toMatch(/not approved/)
    expect(e.message).toContain('aka.ms/mce-reviewappid')
  })

  it('refuses accounts that do not own Minecraft Java Edition', async () => {
    mock.entitlements = () => ok({ items: [{ name: 'game_minecraft_bedrock' }] })
    const e = await signIn()
    expect(e.message).toMatch(/does not own Minecraft: Java Edition/)
    expect(accounts.list()).toHaveLength(0)
    expect(vault.has(`ms:refresh:${UUID}`)).toBe(false)
  })

  it('explains an owned game with no profile yet (404)', async () => {
    mock.profile = () => [404, { error: 'NOT_FOUND' }]
    const e = await signIn()
    expect(e.message).toMatch(/no profile yet/)
  })

  it('requires a configured client ID', async () => {
    clientId = null
    await expect(service.begin()).rejects.toThrow(/not configured/)
    expect(calls['/devicecode']).toBeUndefined()
  })

  it('refuses to start when secure storage is unavailable', async () => {
    makeService(false)
    await expect(service.begin()).rejects.toThrow(/Secure credential storage/)
  })

  it('cancelling stops polling and creates nothing', async () => {
    mock.pollQueue = Array.from({ length: 50 }, () => [400, { error: 'authorization_pending' }] as Reply)
    const done = new Promise<SignInEvent>((resolve) => { const off = service.onSignIn((e) => { off(); resolve(e) }) })
    const start = await service.begin()
    service.cancel(start.sessionId)
    expect((await done).status).toBe('cancelled')
    expect(accounts.list()).toHaveLength(0)
  })
})

describe('launch credentials', () => {
  async function signedIn(): Promise<string> {
    await signIn()
    return accounts.list()[0]!.id
  }

  it('reuses the cached Minecraft token while it is valid (no network)', async () => {
    const id = await signedIn()
    const before = calls['/xbox']
    const creds = await service.getLaunchCredentials(id)
    expect(creds).toMatchObject({ name: 'Notch', uuid: UUID })
    expect(creds.accessToken).toMatch(/^MCTOKEN-/)
    expect(calls['/xbox']).toBe(before)
  })

  it('refreshes after expiry and persists the ROTATED refresh token', async () => {
    const id = await signedIn()
    now += 86_400_000 // a day later
    const creds = await service.getLaunchCredentials(id)
    expect(seen.form.at(-1)).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'RT1' })
    expect(await vault.get(`ms:refresh:${UUID}`)).toBe('RT-R1')
    expect(creds.accessToken).toMatch(/^MCTOKEN-/)
  })

  it('refreshes slightly early so a token cannot expire during startup', async () => {
    const id = await signedIn()
    now += 86_400_000 - 2 * 60 * 1000 // 2 minutes before expiry: inside the 5-minute margin
    await service.getLaunchCredentials(id)
    expect(seen.form.some((f) => f['grant_type'] === 'refresh_token')).toBe(true)
  })

  it('shares one refresh between concurrent callers', async () => {
    const id = await signedIn()
    now += 86_400_000
    const [a, b] = await Promise.all([service.getLaunchCredentials(id), service.getLaunchCredentials(id)])
    expect(a.accessToken).toBe(b.accessToken)
    expect(seen.form.filter((f) => f['grant_type'] === 'refresh_token')).toHaveLength(1)
  })

  it('flags the account (but keeps it) when Microsoft rejects the refresh token, until the user signs in again', async () => {
    const id = await signedIn()
    now += 86_400_000
    mock.refreshReply = () => [400, { error: 'invalid_grant' }]
    await expect(service.getLaunchCredentials(id)).rejects.toMatchObject({ kind: 'reauth' })
    expect(accounts.get(id).needsSignIn).toBe(true)
    const tokenCalls = calls['/token']
    await expect(service.getLaunchCredentials(id)).rejects.toThrow(/Sign in again/)
    expect(calls['/token']).toBe(tokenCalls) // fails fast, no network

    mock.pollQueue = [ok({ access_token: 'MSA9', refresh_token: 'RT9', expires_in: 3600 })]
    expect((await signIn()).status).toBe('success')
    expect(accounts.list()).toHaveLength(1) // same profile: updated, not duplicated
    expect(accounts.get(id).needsSignIn).toBe(false)
    expect(await vault.get(`ms:refresh:${UUID}`)).toBe('RT9')
  })

  it('a network outage while refreshing does NOT flag the account', async () => {
    const id = await signedIn()
    now += 86_400_000
    mock.refreshReply = () => [503, { error: 'temporarily_unavailable' }]
    await expect(service.getLaunchCredentials(id)).rejects.toMatchObject({ kind: 'network' })
    expect(accounts.get(id).needsSignIn).toBe(false)
    expect(await vault.get(`ms:refresh:${UUID}`)).toBe('RT1') // old token kept for the next attempt
  })

  it('removing the account deletes the stored refresh token', async () => {
    const id = await signedIn()
    service.removeAccount(id)
    expect(accounts.list()).toHaveLength(0)
    expect(vault.has(`ms:refresh:${UUID}`)).toBe(false)
  })
})

describe('skins', () => {
  it('returns a PNG data URL for the ACTIVE skin and caches it', async () => {
    await signIn()
    const skins = new SkinService(http, accounts)
    const id = accounts.list()[0]!.id
    const url = await skins.dataUrl(id)
    expect(url).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
    await skins.dataUrl(id)
    expect(calls['/skin.png']).toBe(1)
    expect(calls['/old.png']).toBeUndefined()
  })

  it('rejects content that is not a PNG', async () => {
    await signIn()
    mock.skin = () => ({ status: 200, body: Buffer.from('<html>not an image</html>') })
    expect(await new SkinService(http, accounts).dataUrl(accounts.list()[0]!.id)).toBeNull()
  })
})

describe('network policy', () => {
  it('only allows HTTPS to the sign-in hosts', () => {
    const p = createUrlPolicy(AUTH_HOSTS)
    expect(p(new URL('https://login.microsoftonline.com/consumers/oauth2/v2.0/token'))).toBe(true)
    expect(p(new URL('https://api.minecraftservices.com/minecraft/profile'))).toBe(true)
    expect(p(new URL('http://login.microsoftonline.com/x'))).toBe(false)
    expect(p(new URL('https://login.microsoftonline.com.evil.io/x'))).toBe(false)
    expect(p(new URL('https://cdn.modrinth.com/x'))).toBe(false)
  })
})
