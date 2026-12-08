import { z } from 'zod'

export const AccountTypeSchema = z.enum(['offline', 'microsoft'])

export const AccountSchema = z.object({
  id: z.uuid(),
  type: AccountTypeSchema,
  username: z.string(),
  /** Minecraft profile UUID (for offline accounts: derived locally, NOT a Mojang identity). */
  uuid: z.string(),
  active: z.boolean(),
  createdAt: z.number(),
  /** Microsoft accounts whose refresh token was rejected: the user must sign in again. */
  needsSignIn: z.boolean(),
  /** A skin texture is known for this account (fetch it with accounts:skin). */
  hasSkin: z.boolean()
})
export type Account = z.infer<typeof AccountSchema>

/** Same rules Minecraft applies to usernames. */
export const UsernameSchema = z
  .string()
  .regex(/^[A-Za-z0-9_]{3,16}$/, 'Username must be 3-16 characters: letters, numbers or underscore')

export const CreateOfflineAccountSchema = z.object({ username: UsernameSchema })

/** What the renderer is told when a Microsoft device-code sign-in starts. The device_code itself never leaves main. */
export const SignInStartSchema = z.object({
  sessionId: z.uuid(),
  userCode: z.string(),
  verificationUri: z.string(),
  /** Epoch milliseconds after which the code is no longer valid. */
  expiresAt: z.number()
})
export type SignInStart = z.infer<typeof SignInStartSchema>

export const SignInEventSchema = z.object({
  sessionId: z.uuid(),
  status: z.enum(['pending', 'success', 'error', 'cancelled']),
  message: z.string().nullable(),
  account: AccountSchema.nullable()
})
export type SignInEvent = z.infer<typeof SignInEventSchema>
