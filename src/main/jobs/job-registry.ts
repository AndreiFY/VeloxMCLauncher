import { randomUUID } from 'node:crypto'
import type { DownloadSnapshot, DownloadStatus } from '@shared/downloads'
import { log } from '../app/logger'
import type { DownloadManager } from '../downloads/download-manager'
import type { DownloadRequest } from '../downloads/download-task'
import { SpeedMeter } from '../downloads/speed-meter'

/** What a job body gets to work with. */
export interface JobContext {
  readonly signal: AbortSignal
  setDetail(text: string | null): void
  /** Declare how much work to expect so percentage and ETA are meaningful. */
  addExpected(bytes: number, files: number): void
  /** Download one file as part of this job. Rejects on failure or cancellation. */
  download(request: Omit<DownloadRequest, 'hidden' | 'onBytes'>): Promise<void>
}

type Body = (ctx: JobContext) => Promise<void>
type Listener = (jobs: DownloadSnapshot[]) => void

class Job {
  status: DownloadStatus = 'queued'
  error: string | null = null
  expectedBytes = 0
  expectedFiles = 0
  doneFiles = 0
  doneBytes = 0
  detail: string | null = null
  controller = new AbortController()
  taskIds = new Set<string>()
  meter = new SpeedMeter()
  completion: Promise<void> = Promise.resolve()

  constructor(
    readonly id: string,
    readonly label: string,
    readonly body: Body
  ) {}
}

/**
 * Multi-step operations (install a game version, install Java…). Each job shows up as ONE row with
 * aggregate progress while its individual files are hidden from the download list.
 * Jobs are idempotent by construction (files already present and verified are skipped), so
 * "retry" simply runs the body again.
 */
export class JobRegistry {
  private readonly jobs = new Map<string, Job>()
  private readonly listeners = new Set<Listener>()
  private timer: NodeJS.Timeout | null = null

  constructor(private readonly downloads: DownloadManager) {}

  /** Starts a job. If a job with the same key is already active it is joined instead of duplicated. */
  start(key: string, label: string, body: Body): { id: string; done: Promise<void> } {
    const existing = this.jobs.get(key)
    if (existing && (existing.status === 'queued' || existing.status === 'downloading' || existing.status === 'verifying')) {
      return { id: existing.id, done: existing.completion }
    }
    const job = new Job(randomUUID(), label, body)
    this.jobs.set(key, job)
    this.run(job)
    return { id: job.id, done: job.completion }
  }

  list(): DownloadSnapshot[] {
    return [...this.jobs.values()].map((j) => this.snapshot(j))
  }

  cancel(id: string): boolean {
    const job = this.find(id)
    if (!job || job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') return false
    job.controller.abort()
    for (const taskId of job.taskIds) this.downloads.cancel(taskId)
    return true
  }

  retry(id: string): boolean {
    const job = this.find(id)
    if (!job || (job.status !== 'failed' && job.status !== 'cancelled')) return false
    this.run(job)
    return true
  }

  clearFinished(): void {
    for (const [key, j] of this.jobs) {
      if (j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled') this.jobs.delete(key)
    }
    this.changed(true)
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  // ---------------------------------------------------------------------------------------------

  private find(id: string): Job | undefined {
    return [...this.jobs.values()].find((j) => j.id === id)
  }

  private run(job: Job): void {
    job.status = 'downloading'
    job.error = null
    job.expectedBytes = job.expectedFiles = job.doneFiles = job.doneBytes = 0
    job.taskIds.clear()
    job.controller = new AbortController()
    job.meter.reset()
    this.changed(true)

    const ctx: JobContext = {
      signal: job.controller.signal,
      setDetail: (t) => { job.detail = t; this.changed(false) },
      addExpected: (bytes, files) => { job.expectedBytes += bytes; job.expectedFiles += files; this.changed(false) },
      download: async (request) => {
        if (job.controller.signal.aborted) throw new Error('Cancelled')
        const { id, done } = this.downloads.enqueue({
          ...request,
          hidden: true,
          onBytes: (delta) => { job.doneBytes += delta; if (delta > 0) job.meter.add(delta); this.changed(false) }
        })
        job.taskIds.add(id)
        try {
          await done
          job.doneFiles++
        } finally {
          job.taskIds.delete(id)
        }
      }
    }

    job.completion = job.body(ctx).then(
      () => {
        job.status = 'completed'
        job.detail = null
        this.changed(true)
        log.info('job.completed', { label: job.label })
      },
      (error: unknown) => {
        if (job.controller.signal.aborted) {
          job.status = 'cancelled'
        } else {
          job.status = 'failed'
          job.error = error instanceof Error ? error.message : String(error)
          // Stop sibling transfers: the job already failed.
          job.controller.abort()
          for (const taskId of job.taskIds) this.downloads.cancel(taskId)
          log.error('job.failed', { label: job.label, error: job.error })
        }
        this.changed(true)
        throw error instanceof Error ? error : new Error(String(error))
      }
    )
    job.completion.catch(() => {}) // callers may ignore; failures are surfaced through status
  }

  private snapshot(j: Job): DownloadSnapshot {
    const active = j.status === 'downloading'
    const remaining = j.expectedBytes > 0 ? Math.max(0, j.expectedBytes - j.doneBytes) : null
    return {
      id: j.id,
      kind: 'job',
      pausable: false,
      label: j.label,
      fileName: j.expectedFiles > 0 ? `${j.doneFiles} / ${j.expectedFiles} files` : '',
      host: '',
      detail: j.detail,
      status: j.status,
      receivedBytes: Math.max(0, j.doneBytes),
      totalBytes: j.expectedBytes > 0 ? j.expectedBytes : null,
      bytesPerSecond: active ? j.meter.bytesPerSecond() : 0,
      etaSeconds: active ? j.meter.etaSeconds(remaining) : null,
      error: j.error,
      skipped: false
    }
  }

  private changed(immediate: boolean): void {
    if (immediate) {
      if (this.timer) clearTimeout(this.timer)
      this.timer = null
      this.emit()
      return
    }
    if (this.timer) return
    this.timer = setTimeout(() => { this.timer = null; this.emit() }, 250)
    this.timer.unref?.()
  }

  private emit(): void {
    const list = this.list()
    for (const l of this.listeners) l(list)
  }
}
