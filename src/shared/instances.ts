import { z } from 'zod'

export const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'] as const
export const LoaderSchema = z.enum(LOADERS)
export type Loader = z.infer<typeof LoaderSchema>

/** Trimmed, 1–64 chars, no control characters. */
export const InstanceNameSchema = z
  .string()
  .transform((s) => s.trim())
  .pipe(z.string().min(1, 'Name is required').max(64, 'Name is too long').refine((s) => !/[\u0000-\u001f\u007f]/.test(s), 'Name contains control characters'))

/** Version ids as used by Mojang manifests, e.g. "1.21.4", "24w14a", "1.20.1-pre1". */
export const MinecraftVersionIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/, 'Invalid Minecraft version id')

export const InstanceIdSchema = z.uuid()

export const InstanceSchema = z.object({
  id: InstanceIdSchema,
  name: z.string(),
  minecraftVersion: z.string(),
  loader: LoaderSchema,
  loaderVersion: z.string().nullable(),
  createdAt: z.number(),
  lastPlayedAt: z.number().nullable()
})
export type Instance = z.infer<typeof InstanceSchema>

export const CreateInstanceSchema = z.object({
  name: InstanceNameSchema,
  minecraftVersion: MinecraftVersionIdSchema,
  loader: LoaderSchema,
  loaderVersion: z.string().max(64).regex(/^[A-Za-z0-9._+-]+$/).nullable().default(null)
})
export type CreateInstanceInput = z.infer<typeof CreateInstanceSchema>

export const RenameInstanceSchema = z.object({ id: InstanceIdSchema, name: InstanceNameSchema })
export const CloneInstanceSchema = z.object({ id: InstanceIdSchema, name: InstanceNameSchema })
