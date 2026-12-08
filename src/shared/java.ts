import { z } from 'zod'

export const JavaInstallSchema = z.object({
  path: z.string(),
  major: z.number(),
  version: z.string(),
  vendor: z.string().nullable(),
  arch: z.string().nullable(),
  /** 'managed' = downloaded by the launcher from Mojang; 'system' = found on this machine. */
  source: z.enum(['managed', 'system'])
})
export type JavaInstall = z.infer<typeof JavaInstallSchema>
