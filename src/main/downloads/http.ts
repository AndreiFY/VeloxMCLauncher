import type { UrlPolicy } from './url-policy'

export class DownloadHttpError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    /** Transient failures (network, 5xx, 429) are retried automatically. */
    readonly retryable: boolean
  ) {
    super(message)
    this.name = 'DownloadHttpError'
  }
}

const MAX_REDIRECTS = 5

/**
 * GET with manual redirect handling so EVERY hop is checked against the URL policy
 * before a request is made to it.
 */
export async function fetchChecked(
  start: URL,
  init: { headers?: Record<string, string>; signal: AbortSignal },
  policy: UrlPolicy,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!policy(url)) throw new DownloadHttpError(`Blocked by URL policy: ${url.protocol}//${url.host}`, null, false)
    let res: Response
    try {
      res = await fetchImpl(url, { ...init, redirect: 'manual' })
    } catch (error) {
      if (init.signal.aborted) throw error
      throw new DownloadHttpError(`Network error: ${error instanceof Error ? error.message : String(error)}`, null, true)
    }
    if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
      await res.body?.cancel()
      url = new URL(res.headers.get('location')!, url)
      continue
    }
    return res
  }
  throw new DownloadHttpError('Too many redirects', null, false)
}

export function statusError(status: number): DownloadHttpError {
  return new DownloadHttpError(`Server responded with HTTP ${status}`, status, status >= 500 || status === 429 || status === 408)
}
