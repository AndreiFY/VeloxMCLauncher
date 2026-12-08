import { z } from 'zod'

export const DownloadStatusSchema = z.enum([
  'queued',
  'downloading',
  'paused',
  'verifying',
  'completed',
  'failed',
  'cancelled'
])
export type DownloadStatus = z.infer<typeof DownloadStatusSchema>

/** What the renderer sees. Deliberately excludes absolute filesystem paths. */
export const DownloadSnapshotSchema = z.object({
  id: z.string(),
  /** 'file' = single transfer; 'job' = a multi-step operation such as installing a game version. */
  kind: z.enum(['file', 'job']),
  /** Extra progress text, e.g. "812 / 3,901 files". */
  detail: z.string().nullable(),
  /** Whether pause/resume is supported for this item. */
  pausable: z.boolean(),
  label: z.string(),
  fileName: z.string(),
  host: z.string(),
  status: DownloadStatusSchema,
  receivedBytes: z.number(),
  totalBytes: z.number().nullable(),
  bytesPerSecond: z.number(),
  etaSeconds: z.number().nullable(),
  error: z.string().nullable(),
  /** True when the file was already present and verified, so nothing was downloaded. */
  skipped: z.boolean()
})
export type DownloadSnapshot = z.infer<typeof DownloadSnapshotSchema>

export const ACTIVE_STATUSES: readonly DownloadStatus[] = ['queued', 'downloading', 'paused', 'verifying']
