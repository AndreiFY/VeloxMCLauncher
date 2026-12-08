import { z } from 'zod'

export const VersionTypeSchema = z.enum(['release', 'snapshot', 'old_beta', 'old_alpha'])
export type VersionType = z.infer<typeof VersionTypeSchema>

export const VersionEntrySchema = z.object({
  id: z.string(),
  type: VersionTypeSchema,
  releaseTime: z.string()
})
export type VersionEntry = z.infer<typeof VersionEntrySchema>

export const VersionListSchema = z.object({
  latest: z.object({ release: z.string(), snapshot: z.string() }),
  versions: z.array(VersionEntrySchema),
  /** True when the list came from the on-disk cache because Mojang could not be reached. */
  stale: z.boolean()
})
export type VersionList = z.infer<typeof VersionListSchema>
