import type { DownloadSnapshot, DownloadStatus } from '@shared/downloads'
import { SpeedMeter } from './speed-meter'
import type { ExpectedHash } from './verify'

export interface DownloadRequest {
  url: string
  /** Absolute destination. Must be inside the manager's allowed root. */
  destination: string
  label: string
  hash?: ExpectedHash
  /** Expected size in bytes, if the source metadata provides it. */
  size?: number
}

export const FINISHED: readonly DownloadStatus[] = ['completed', 'failed', 'cancelled']

export interface Deferred {
  promise: Promise<void>
  resolve(): void
  reject(error: Error): void
}

export function deferred(): Deferred {
  let resolve!: () => void
  let reject!: (e: Error) => void
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej })
  promise.catch(() => {}) // a caller that ignores `done` must not trigger unhandled rejections
  return { promise, resolve, reject }
}

export class DownloadTask {
  status: DownloadStatus = 'queued'
  receivedBytes = 0
  totalBytes: number | null
  error: string | null = null
  skipped = false
  attempts = 0
  abort: AbortController | null = null
  stopReason: 'pause' | 'cancel' | null = null
  meter = new SpeedMeter()
  done = deferred()

  constructor(
    readonly id: string,
    readonly request: DownloadRequest,
    readonly url: URL,
    readonly destination: string,
    readonly partPath: string
  ) {
    this.totalBytes = request.size ?? null
  }

  snapshot(): DownloadSnapshot {
    const downloading = this.status === 'downloading'
    const remaining = this.totalBytes === null ? null : this.totalBytes - this.receivedBytes
    return {
      id: this.id,
      label: this.request.label,
      fileName: this.destination.split(/[\\/]/).pop() ?? this.destination,
      host: this.url.host,
      status: this.status,
      receivedBytes: this.receivedBytes,
      totalBytes: this.totalBytes,
      bytesPerSecond: downloading ? this.meter.bytesPerSecond() : 0,
      etaSeconds: downloading ? this.meter.etaSeconds(remaining) : null,
      error: this.error,
      skipped: this.skipped
    }
  }
}
