import type { z } from 'zod'
import { UserFacingError } from '../app/errors'
import { DownloadHttpError, fetchChecked } from '../downloads/http'
import type { UrlPolicy } from '../downloads/url-policy'

export type JsonFetcher = <T>(url: string, schema: z.ZodType<T>, opts?: { maxBytes?: number; signal?: AbortSignal }) => Promise<T>

export interface JsonFetcherOptions {
  policy: UrlPolicy
  fetchImpl?: typeof fetch
  timeoutMs?: number
  userAgent: string
}

/** GET + validate JSON. Every hop is policy-checked; the body is size-capped and schema-validated. */
export function createJsonFetcher(o: JsonFetcherOptions): JsonFetcher {
  return async (rawUrl, schema, opts = {}) => {
    const url = new URL(rawUrl)
    const timeout = AbortSignal.timeout(o.timeoutMs ?? 30_000)
    const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout
    const maxBytes = opts.maxBytes ?? 20 * 1024 * 1024
    try {
      const res = await fetchChecked(url, { signal, headers: { accept: 'application/json', 'user-agent': o.userAgent } }, o.policy, o.fetchImpl)
      if (!res.ok) {
        await res.body?.cancel()
        throw new DownloadHttpError(`HTTP ${res.status} from ${url.host}`, res.status, false)
      }
      const length = Number(res.headers.get('content-length'))
      if (Number.isFinite(length) && length > maxBytes) throw new DownloadHttpError('Response too large', null, false)
      const buf = await res.arrayBuffer()
      if (buf.byteLength > maxBytes) throw new DownloadHttpError('Response too large', null, false)
      const parsed = schema.safeParse(JSON.parse(new TextDecoder().decode(buf)))
      if (!parsed.success) throw new Error(`Unexpected response format from ${url.host}`)
      return parsed.data
    } catch (error) {
      if (error instanceof UserFacingError) throw error
      if (opts.signal?.aborted) throw error
      const reason = error instanceof Error ? error.message : String(error)
      throw new UserFacingError(`Could not load data from ${url.host}: ${reason}`)
    }
  }
}
