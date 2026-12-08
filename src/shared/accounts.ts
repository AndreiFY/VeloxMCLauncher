import { z } from 'zod'

export const AccountTypeSchema = z.enum(['offline', 'microsoft'])

export const AccountSchema = z.object({
  id: z.uuid(),
  type: AccountTypeSchema,
  username: z.string(),
  /** Minecraft profile UUID (for offline accounts: derived locally, NOT a Mojang identity). */
  uuid: z.string(),
  active: z.boolean(),
  createdAt: z.number()
})
export type Account = z.infer<typeof AccountSchema>

/** Same rules Minecraft applies to usernames. */
export const UsernameSchema = z
  .string()
  .regex(/^[A-Za-z0-9_]{3,16}$/, 'Username must be 3–16 characters: letters, numbers or underscore')

export const CreateOfflineAccountSchema = z.object({ username: UsernameSchema })
