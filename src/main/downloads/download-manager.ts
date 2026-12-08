import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { once } from 'node:events'
import { dirname, resolve } from 'node:path'
import type { DownloadSnapshot } from '@shared/downloads'
import { log } from '../app/logger'
import { resolveInside } from '../fs/safe-path'
import { deferred, DownloadTask, FINISHED, type DownloadRequest } from './download-task'
import { DownloadHttpError, fetchChecked, statusError } from './http'
import type { UrlPolicy } from './url-policy'
import { matchesHash } from './verify'

export interface DownloadManagerOptions {
  /** Every destination must be inside this directory. */
  allowedRoot: string
  concurrency: number
  urlPolicy: UrlPolicy
  fetchImpl?: typeof fetch
  /** Automatic retries for transient failures (network errors, 5xx, 429). */
  maxRetries?: number
  retryDelayMs?: number
}

type Listener = (downloads: DownloadSnapshot[]) => void

const dedupeKey = (p: string): string => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p))

export class DownloadManager {
  private readonly tasks = new Map<string, DownloadTask>()
  private readonly byDestination = new Map<string, DownloadTask>()
  private readonly running = new Set<DownloadTask>()
  private readonly listeners = new Set<Listener>()
  private concurrency: number
  private flushTimer: NodeJS.Timeout | null = null

  constructor(private readonly opts: DownloadManagerOptions) {
    this.concurrency = opts.concurrency
  }

  // ---- public API --------------------------------------------------------------------------

  /**
   * Queue a download. Re-requesting an in-flight destination returns the existing task
   * (no duplicate transfer). A different URL for the same destination is rejected.
   */
  enqueue(request: DownloadRequest): { id: string; done: Promise<void> } {
    const url = new URL(request.url)
    if (!this.opts.urlPolicy(url)) throw new Error(`Download blocked by URL policy: ${url.host}`)
    const destination = resolveInside(this.opts.allowedRoot, request.destination)
    const key = dedupeKey(destination)

    const existing = this.byDestination.get(key)
    if (existing && !FINISHED.includes(existing.status)) {
      if (existing.url.href !== url.href) throw new Error('A different download is already writing to this destination')
      return { id: existing.id, done: existing.done.promise }
    }
    if (existing) this.tasks.delete(existing.id)

    const task = new DownloadTask(randomUUID(), request, url, destination, `${destination}.part`)
    this.tasks.set(task.id, task)
    this.byDestination.set(key, task)
    this.changed(true)
    this.pump()
    return { id: task.id, done: task.done.promise }
  }

  list(): DownloadSnapshot[] {
    return [...this.tasks.values()].filter((t) => !t.request.hidden).map((t) => t.snapshot())
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setConcurrency(n: number): void {
    this.concurrency = Math.max(1, Math.floor(n))
    this.pump()
  }

  pause(id: string): boolean {
    const t = this.tasks.get(id)
    if (!t) return false
    if (t.status === 'queued') {
      t.status = 'paused'
      this.changed(true)
      return true
    }
    if (t.status === 'downloading') {
      t.stopReason = 'pause'
      t.abort?.abort()
      return true
    }
    return false
  }

  resume(id: string): boolean {
    const t = this.tasks.get(id)
    if (!t || t.status !== 'paused') return false
    t.stopReason = null
    t.status = 'queued'
    this.changed(true)
    this.pump()
    return true
  }

  cancel(id: string): boolean {
    const t = this.tasks.get(id)
    if (!t) return false
    if (t.status === 'queued' || t.status === 'paused') {
      void this.finishCancelled(t)
      return true
    }
    if (t.status === 'downloading') {
      t.stopReason = 'cancel'
      t.abort?.abort()
      return true
    }
    return false // verifying/finished: nothing to cancel
  }

  /** Restart a failed or cancelled download from scratch. */
  retry(id: string): boolean {
    const t = this.tasks.get(id)
    if (!t || (t.status !== 'failed' && t.status !== 'cancelled')) return false
    if (this.byDestination.get(dedupeKey(t.destination)) !== t) return false
    t.status = 'queued'
    t.error = null
    t.setReceived(0)
    t.attempts = 0
    t.stopReason = null
    t.skipped = false
    t.totalBytes = t.request.size ?? null
    t.done = deferred()
    this.changed(true)
    this.pump()
    return true
  }

  clearFinished(): void {
    for (const t of [...this.tasks.values()]) {
      if (!FINISHED.includes(t.status)) continue
      this.tasks.delete(t.id)
      if (this.byDestination.get(dedupeKey(t.destination)) === t) this.byDestination.delete(dedupeKey(t.destination))
    }
    this.changed(true)
  }

  // ---- scheduling ----------------------------------------------------------------------------

  private pump(): void {
    for (const t of this.tasks.values()) {
      if (this.running.size >= this.concurrency) return
      if (t.status !== 'queued' || this.running.has(t)) continue
      this.running.add(t)
      // Claim the task synchronously so a pause/cancel arriving before the first await is not lost.
      t.status = 'downloading'
      t.stopReason = null
      t.abort = new AbortController()
      void this.run(t).finally(() => {
        this.running.delete(t)
        if (t.request.hidden && FINISHED.includes(t.status)) this.forget(t)
        this.changed(true)
        this.pump()
      })
    }
  }

  private async run(t: DownloadTask): Promise<void> {
    try {
      const presentSize = await this.alreadyPresent(t)
      if (await this.honourStop(t)) return
      if (presentSize !== null) {
        t.skipped = true
        t.totalBytes = presentSize
        t.setReceived(presentSize)
        t.status = 'completed'
        this.changed(true)
        t.done.resolve()
        log.info('download.skipped_verified', { file: t.destination })
        return
      }
      for (;;) {
        try {
          if (await this.honourStop(t)) return
          t.status = 'downloading'
          t.meter.reset()
          this.changed(true)
          await this.transfer(t)
          await this.finalize(t)
          t.status = 'completed'
          this.changed(true)
          t.done.resolve()
          log.info('download.completed', { file: t.destination, bytes: t.receivedBytes })
          return
        } catch (error) {
          if (await this.honourStop(t)) return
          const retryable = error instanceof DownloadHttpError && error.retryable
          if (retryable && t.attempts < (this.opts.maxRetries ?? 2)) {
            t.attempts++
            log.warn('download.retrying', { file: t.destination, attempt: t.attempts, error: String(error) })
            await this.sleep(t, (this.opts.retryDelayMs ?? 500) * 2 ** (t.attempts - 1))
            // A pause/cancel during backoff aborts the sleep; the loop top honours it.
            continue
          }
          throw error
        }
      }
    } catch (error) {
      t.status = 'failed'
      t.error = error instanceof Error ? error.message : String(error)
      this.changed(true)
      t.done.reject(new Error(t.error))
      log.error('download.failed', { file: t.destination, error: t.error })
    }
  }

  /** Hidden tasks are owned by a job, which holds their outcome; drop them so thousands of files do not accumulate. */
  private forget(t: DownloadTask): void {
    this.tasks.delete(t.id)
    if (this.byDestination.get(dedupeKey(t.destination)) === t) this.byDestination.delete(dedupeKey(t.destination))
  }

  /** Applies a pending pause/cancel request. Returns true if the task stopped. */
  private async honourStop(t: DownloadTask): Promise<boolean> {
    if (t.stopReason === 'pause') {
      t.status = 'paused'
      this.changed(true)
      return true
    }
    if (t.stopReason === 'cancel') {
      await this.finishCancelled(t)
      return true
    }
    return false
  }

  // ---- transfer -------------------------------------------------------------------------------

  /** Size of the verified file already on disk, or null if it must be downloaded. */
  private async alreadyPresent(t: DownloadTask): Promise<number | null> {
    const info = await stat(t.destination).catch(() => null)
    if (!info?.isFile()) return null
    const { hash, size } = t.request
    if (size !== undefined && info.size !== size) return null
    if (hash) {
      t.status = 'verifying'
      this.changed(true)
      return (await matchesHash(t.destination, hash)) ? info.size : null
    }
    return size !== undefined ? info.size : null // size-only match is accepted; with no metadata we cannot trust it
  }

  private async transfer(t: DownloadTask): Promise<void> {
    const signal = t.abort!.signal
    await mkdir(dirname(t.destination), { recursive: true })
    const offset = (await stat(t.partPath).catch(() => null))?.size ?? 0

    const res = await fetchChecked(
      t.url,
      { signal, headers: offset > 0 ? { Range: `bytes=${offset}-` } : {} },
      this.opts.urlPolicy,
      this.opts.fetchImpl
    )

    let append = false
    if (res.status === 206) {
      const match = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(res.headers.get('content-range') ?? '')
      if (!match || Number(match[1]) !== offset) {
        await res.body?.cancel()
        await rm(t.partPath, { force: true })
        throw new DownloadHttpError('Server returned an unexpected byte range; restarting', null, true)
      }
      append = true
      t.totalBytes = match[2] === '*' ? t.totalBytes : Number(match[2])
    } else if (res.status === 200) {
      const length = Number(res.headers.get('content-length'))
      t.totalBytes = Number.isFinite(length) && length > 0 ? length : t.request.size ?? null
    } else {
      await res.body?.cancel()
      if (res.status === 416) {
        await rm(t.partPath, { force: true }) // stale partial file: restart cleanly
        throw new DownloadHttpError('Server rejected resume; restarting', 416, true)
      }
      throw statusError(res.status)
    }
    if (t.request.size !== undefined && t.totalBytes !== null && t.totalBytes !== t.request.size) {
      await res.body?.cancel()
      throw new DownloadHttpError(`Unexpected file size (${t.totalBytes}, expected ${t.request.size})`, null, false)
    }
    if (!res.body) throw new DownloadHttpError('Empty response body', null, true)

    t.setReceived(append ? offset : 0)
    const out = createWriteStream(t.partPath, { flags: append ? 'a' : 'w' })
    let writeError: Error | null = null
    out.on('error', (e) => { writeError = e })
    const reader = res.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (writeError) throw writeError
        if (!out.write(value)) await once(out, 'drain')
        t.setReceived(t.receivedBytes + value.byteLength)
        t.meter.add(value.byteLength)
        this.changed(false)
      }
      out.end()
      await once(out, 'finish')
    } catch (error) {
      out.destroy()
      await once(out, 'close').catch(() => {})
      if (signal.aborted) throw error
      if (writeError) throw writeError // disk errors are not retryable
      throw new DownloadHttpError(`Connection lost: ${error instanceof Error ? error.message : String(error)}`, null, true)
    }
    await once(out, 'close')

    if (t.totalBytes !== null && t.receivedBytes !== t.totalBytes) {
      throw new DownloadHttpError(`Incomplete download (${t.receivedBytes}/${t.totalBytes} bytes)`, null, true)
    }
  }

  private async finalize(t: DownloadTask): Promise<void> {
    t.status = 'verifying'
    this.changed(true)
    const { hash } = t.request
    if (hash && !(await matchesHash(t.partPath, hash))) {
      await rm(t.partPath, { force: true })
      throw new Error('Integrity check failed: downloaded file does not match the expected checksum')
    }
    await rename(t.partPath, t.destination)
  }

  private async finishCancelled(t: DownloadTask): Promise<void> {
    await rm(t.partPath, { force: true }).catch(() => {})
    t.status = 'cancelled'
    t.setReceived(0)
    t.done.reject(new Error('Download cancelled'))
    this.changed(true)
  }

  private sleep(t: DownloadTask, ms: number): Promise<void> {
    return new Promise((res) => {
      const timer = setTimeout(res, ms)
      t.abort?.signal.addEventListener('abort', () => { clearTimeout(timer); res() }, { once: true })
    })
  }

  // ---- change notification --------------------------------------------------------------------

  /** `immediate` flushes now; progress ticks are coalesced to ~4/s. */
  private changed(immediate: boolean): void {
    if (immediate) {
      if (this.flushTimer) clearTimeout(this.flushTimer)
      this.flushTimer = null
      this.emit()
      return
    }
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => { this.flushTimer = null; this.emit() }, 250)
    this.flushTimer.unref?.()
  }

  private emit(): void {
    const snapshot = this.list()
    for (const l of this.listeners) l(snapshot)
  }
}
