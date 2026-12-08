import { z } from 'zod'
import type { MsEndpoints } from './endpoints'
import { MicrosoftAuthError } from './errors'
import type { AuthHttp } from './http'

const XboxTokenSchema = z.object({
  Token: z.string(),
  DisplayClaims: z.object({ xui: z.array(z.object({ uhs: z.string() })).min(1) })
})
const McLoginSchema = z.object({ access_token: z.string(), expires_in: z.number() })
const EntitlementsSchema = z.object({ items: z.array(z.object({ name: z.string() })) })
const ProfileSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{32}$/),
  name: z.string(),
  skins: z.array(z.object({ state: z.string(), url: z.string(), variant: z.string().optional() })).default([])
})

/** XSTS "XErr" codes documented on the Minecraft wiki. */
export function describeXstsError(xerr: number | null): string {
  switch (xerr) {
    case 2148916227:
      return 'This Xbox account has been banned from Xbox services.'
    case 2148916233:
      return 'This Microsoft account has no Xbox profile yet. Sign in once at xbox.com to create one, then try again.'
    case 2148916235:
      return 'Xbox Live is not available in this account\'s country or region.'
    case 2148916236:
    case 2148916237:
      return 'Xbox requires additional verification for this account (for example adult verification). Complete it on the Xbox website, then try again.'
    case 2148916238:
      return 'This is a child account. An adult must add it to a Microsoft Family before it can play Minecraft.'
    case 2148916262:
      return 'Xbox rejected the request. Try signing in again.'
    default:
      return `Xbox sign-in failed${xerr ? ` (error ${xerr})` : ''}.`
  }
}

export interface MinecraftProfile {
  /** Dashed UUID. */
  uuid: string
  name: string
  skinUrl: string | null
}
export interface MinecraftSession {
  accessToken: string
  /** Epoch ms. */
  expiresAt: number
  profile: MinecraftProfile
}

function dashed(id: string): string {
  const h = id.toLowerCase()
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

async function xboxUserToken(http: AuthHttp, ep: MsEndpoints, msAccessToken: string): Promise<{ token: string; uhs: string }> {
  const res = await http.postJson(ep.xboxUser, {
    Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT'
  })
  const ok = XboxTokenSchema.safeParse(res.body)
  if (res.status !== 200 || !ok.success) throw new MicrosoftAuthError('Xbox Live sign-in failed. Try again later.', res.status >= 500 ? 'network' : 'service')
  return { token: ok.data.Token, uhs: ok.data.DisplayClaims.xui[0]!.uhs }
}

async function xstsToken(http: AuthHttp, ep: MsEndpoints, xboxToken: string): Promise<{ token: string; uhs: string }> {
  const res = await http.postJson(ep.xsts, {
    Properties: { SandboxId: 'RETAIL', UserTokens: [xboxToken] },
    RelyingParty: 'rp://api.minecraftservices.com/',
    TokenType: 'JWT'
  })
  const ok = XboxTokenSchema.safeParse(res.body)
  if (res.status === 200 && ok.success) return { token: ok.data.Token, uhs: ok.data.DisplayClaims.xui[0]!.uhs }
  if (res.status === 401) {
    const xerr = z.object({ XErr: z.number() }).safeParse(res.body)
    throw new MicrosoftAuthError(describeXstsError(xerr.success ? xerr.data.XErr : null), 'blocked')
  }
  throw new MicrosoftAuthError('Xbox Live authorization failed. Try again later.', res.status >= 500 ? 'network' : 'service')
}

async function minecraftToken(http: AuthHttp, ep: MsEndpoints, uhs: string, xsts: string): Promise<{ token: string; expiresIn: number }> {
  const res = await http.postJson(ep.minecraftLogin, { identityToken: `XBL3.0 x=${uhs};${xsts}` })
  const ok = McLoginSchema.safeParse(res.body)
  if (res.status === 200 && ok.success) return { token: ok.data.access_token, expiresIn: ok.data.expires_in }
  if (res.status === 403) {
    throw new MicrosoftAuthError(
      'Mojang has not approved this application ID for Minecraft sign-in yet. Request approval at https://aka.ms/mce-reviewappid (see docs/MICROSOFT_AUTH.md).',
      'not-approved'
    )
  }
  throw new MicrosoftAuthError('Minecraft sign-in failed. Try again later.', res.status >= 500 || res.status === 429 ? 'network' : 'service')
}

/** The account must own Minecraft: Java Edition (`game_minecraft` / `product_minecraft`). */
async function requireOwnership(http: AuthHttp, ep: MsEndpoints, mcToken: string): Promise<void> {
  const res = await http.getJson(ep.entitlements, mcToken)
  const ok = EntitlementsSchema.safeParse(res.body)
  if (res.status !== 200 || !ok.success) throw new MicrosoftAuthError('Could not verify Minecraft ownership. Try again later.', res.status >= 500 ? 'network' : 'service')
  if (!ok.data.items.some((i) => i.name === 'game_minecraft' || i.name === 'product_minecraft')) {
    throw new MicrosoftAuthError('This Microsoft account does not own Minecraft: Java Edition.', 'not-owned')
  }
}

async function fetchProfile(http: AuthHttp, ep: MsEndpoints, mcToken: string): Promise<MinecraftProfile> {
  const res = await http.getJson(ep.profile, mcToken)
  if (res.status === 404) {
    throw new MicrosoftAuthError('This account owns Minecraft but has no profile yet. Sign in once with the official Minecraft Launcher to choose a username, then try again.', 'no-profile')
  }
  const ok = ProfileSchema.safeParse(res.body)
  if (res.status !== 200 || !ok.success) throw new MicrosoftAuthError('Could not load the Minecraft profile. Try again later.', res.status >= 500 ? 'network' : 'service')
  const skin = ok.data.skins.find((s) => s.state === 'ACTIVE') ?? null
  return { uuid: dashed(ok.data.id), name: ok.data.name, skinUrl: skin?.url ?? null }
}

/**
 * Microsoft access token -> Xbox Live -> XSTS -> Minecraft token, then verifies ownership and loads the profile.
 * Ownership is re-checked on every exchange, so a refunded or lapsed account stops working.
 */
export async function authenticateMinecraft(http: AuthHttp, ep: MsEndpoints, msAccessToken: string, now: () => number = Date.now): Promise<MinecraftSession> {
  const xbox = await xboxUserToken(http, ep, msAccessToken)
  const xsts = await xstsToken(http, ep, xbox.token)
  const mc = await minecraftToken(http, ep, xsts.uhs, xsts.token)
  await requireOwnership(http, ep, mc.token)
  const profile = await fetchProfile(http, ep, mc.token)
  return { accessToken: mc.token, expiresAt: now() + mc.expiresIn * 1000, profile }
}
