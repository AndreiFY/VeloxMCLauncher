import { z } from 'zod'
import { MS_SCOPE, type MsEndpoints } from './endpoints'
import { MicrosoftAuthError } from './errors'
import type { AuthHttp } from './http'

const DeviceCodeSchema = z.object({
  device_code: z.string(),
  user_code: z.string(),
  verification_uri: z.string(),
  expires_in: z.number(),
  interval: z.number().optional()
})
const TokenSchema = z.object({ access_token: z.string(), refresh_token: z.string().optional(), expires_in: z.number() })
const ErrorSchema = z.object({ error: z.string() })

export interface DeviceCode {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresAt: number
  intervalSeconds: number
}
export interface MsTokens {
  accessToken: string
  /** Absent only if Microsoft did not issue a new one; callers keep the previous token then. */
  refreshToken: string | null
}

function errorCode(body: unknown): string | null {
  const parsed = ErrorSchema.safeParse(body)
  return parsed.success ? parsed.data.error : null
}

const DEFAULT_SLEEP = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')) }, { once: true })
  })

export async function startDeviceCode(http: AuthHttp, ep: MsEndpoints, clientId: string, now: () => number = Date.now): Promise<DeviceCode> {
  const res = await http.postForm(ep.deviceCode, { client_id: clientId, scope: MS_SCOPE })
  const parsed = DeviceCodeSchema.safeParse(res.body)
  if (res.status !== 200 || !parsed.success) {
    const code = errorCode(res.body)
    if (code === 'invalid_client' || code === 'unauthorized_client' || res.status === 400 || res.status === 401) {
      throw new MicrosoftAuthError(
        'Microsoft rejected this application ID. It must be an Azure app registered for personal Microsoft accounts with public client flows enabled (see docs/MICROSOFT_AUTH.md).',
        'config'
      )
    }
    throw new MicrosoftAuthError('Microsoft sign-in is temporarily unavailable. Try again later.', 'service')
  }
  const d = parsed.data
  return { deviceCode: d.device_code, userCode: d.user_code, verificationUri: d.verification_uri, expiresAt: now() + d.expires_in * 1000, intervalSeconds: d.interval ?? 5 }
}

export interface PollOptions {
  signal?: AbortSignal
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  now?: () => number
}

/** Polls the token endpoint until the user finishes (or declines / the code expires). */
export async function pollForToken(http: AuthHttp, ep: MsEndpoints, clientId: string, code: DeviceCode, opts: PollOptions = {}): Promise<MsTokens> {
  const sleep = opts.sleep ?? DEFAULT_SLEEP
  const now = opts.now ?? Date.now
  let interval = code.intervalSeconds
  for (;;) {
    await sleep(interval * 1000, opts.signal)
    if (now() >= code.expiresAt) throw new MicrosoftAuthError('The sign-in code expired. Start again.', 'expired')
    const res = await http.postForm(
      ep.token,
      { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: code.deviceCode },
      opts.signal
    )
    const ok = TokenSchema.safeParse(res.body)
    if (res.status === 200 && ok.success) return { accessToken: ok.data.access_token, refreshToken: ok.data.refresh_token ?? null }
    switch (errorCode(res.body)) {
      case 'authorization_pending':
        continue
      case 'slow_down': // RFC 8628 section 3.5 (not described on Microsoft's page): back off by 5 seconds
        interval += 5
        continue
      case 'authorization_declined':
        throw new MicrosoftAuthError('Sign-in was declined.', 'denied')
      case 'expired_token':
        throw new MicrosoftAuthError('The sign-in code expired. Start again.', 'expired')
      default:
        throw new MicrosoftAuthError('Microsoft sign-in failed. Start again.', 'service')
    }
  }
}

const REAUTH_ERRORS = new Set(['invalid_grant', 'interaction_required', 'consent_required', 'unauthorized_client', 'invalid_client'])

/** Exchanges a refresh token. Microsoft rotates refresh tokens: callers must store the returned one. */
export async function refreshTokens(http: AuthHttp, ep: MsEndpoints, clientId: string, refreshToken: string): Promise<MsTokens> {
  const res = await http.postForm(ep.token, { grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, scope: MS_SCOPE })
  const ok = TokenSchema.safeParse(res.body)
  if (res.status === 200 && ok.success) return { accessToken: ok.data.access_token, refreshToken: ok.data.refresh_token ?? null }
  const code = errorCode(res.body)
  if (code && REAUTH_ERRORS.has(code)) throw new MicrosoftAuthError('Your Microsoft session expired. Sign in again.', 'reauth')
  if (res.status >= 500 || res.status === 429) throw new MicrosoftAuthError('Microsoft is temporarily unavailable. Try again shortly.', 'network')
  throw new MicrosoftAuthError('Could not refresh your Microsoft session. Try again, or sign in again.', 'service')
}
