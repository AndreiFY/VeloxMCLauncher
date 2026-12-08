import type { UrlPolicy } from '../../downloads/url-policy'
import { MicrosoftAuthError } from './errors'

export interface HttpResult {
  status: number
  /** Parsed JSON body, or null if the body was empty or not JSON. */
  body: unknown
}

export interface AuthHttp {
  postForm(url: string, params: Record<string, string>, signal?: AbortSignal): Promise<HttpResult>
  postJson(url: string, body: unknown, signal?: AbortSignal): Promise<HttpResult>
  getJson(url: string, bearer: string, signal?: AbortSignal): Promise<HttpResult>
  /** Small binary download (skin textures). Returns null on any non-200. */
  getBytes(url: string, maxBytes: number, signal?: AbortSignal): Promise<Buffer | null>
}

const MAX_BODY = 1024 * 1024

/**
 * Minimal HTTPS client for the auth chain. Never follows redirects, checks the host allowlist before
 * every request, caps response size, and never logs request or response bodies (they contain tokens).
 */
export function createAuthHttp(opts: { policy: UrlPolicy; userAgent: string; fetchImpl?: typeof fetch; timeoutMs?: number }): AuthHttp {
  const doFetch = opts.fetchImpl ?? fetch

  async function send(url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
    const target = new URL(url)
    if (!opts.policy(target)) throw new MicrosoftAuthError(`Blocked request to ${target.host}`, 'service')
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 20_000)
    try {
      const res = await doFetch(target, {
        ...init,
        redirect: 'manual',
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        headers: { 'user-agent': opts.userAgent, accept: 'application/json', ...(init.headers as Record<string, string>) }
      })
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel()
        throw new MicrosoftAuthError(`Unexpected redirect from ${target.host}`, 'service')
      }
      return res
    } catch (error) {
      if (error instanceof MicrosoftAuthError) throw error
      if (signal?.aborted) throw error
      throw new MicrosoftAuthError(`Could not reach ${target.host}. Check your internet connection and try again.`, 'network')
    }
  }

  async function readJson(res: Response): Promise<HttpResult> {
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > MAX_BODY) throw new MicrosoftAuthError('Unexpectedly large response from the sign-in service', 'service')
    try {
      return { status: res.status, body: buf.length ? JSON.parse(buf.toString('utf8')) : null }
    } catch {
      return { status: res.status, body: null }
    }
  }

  return {
    async postForm(url, params, signal) {
      return readJson(await send(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() }, signal))
    },
    async postJson(url, body, signal) {
      return readJson(await send(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, signal))
    },
    async getJson(url, bearer, signal) {
      return readJson(await send(url, { method: 'GET', headers: { authorization: `Bearer ${bearer}` } }, signal))
    },
    async getBytes(url, maxBytes, signal) {
      const res = await send(url, { method: 'GET', headers: { accept: 'image/png' } }, signal)
      if (res.status !== 200) {
        await res.body?.cancel()
        return null
      }
      const buf = Buffer.from(await res.arrayBuffer())
      return buf.length <= maxBytes ? buf : null
    }
  }
}
