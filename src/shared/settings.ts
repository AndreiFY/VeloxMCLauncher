import { z } from 'zod'

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a #RRGGBB color')

/** Official VeloxMC brand colors: the defaults, always restorable. */
export const BRAND_COLORS = { primary: '#58D6FF', secondary: '#9DEAFF' } as const

/*
 * Defaults are deliberately NOT expressed with `.default()`: in Zod 4, `.partial()` still applies
 * defaults for absent keys, which would make a patch silently reset unrelated fields.
 * Schemas validate; DEFAULT_SETTINGS supplies values.
 */
export const AppearanceShape = z.object({ accentPrimary: hex, accentSecondary: hex })

export const JavaShape = z.object({
  /** Absolute path to a java executable, or null for automatic selection. */
  path: z.string().max(1024).nullable(),
  minRamMb: z.number().int().min(128).max(1_048_576),
  maxRamMb: z.number().int().min(256).max(1_048_576),
  jvmArgs: z.string().max(4000)
})

export const GameShape = z.object({
  width: z.number().int().min(320).max(16_384),
  height: z.number().int().min(240).max(16_384),
  fullscreen: z.boolean()
})

export const DownloadsShape = z.object({ concurrency: z.number().int().min(1).max(16) })

/** Azure application (client) ID for Microsoft sign-in. Public identifier, not a secret; must be approved by Mojang. */
export const AccountsShape = z.object({
  microsoftClientId: z
    .string()
    .regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/, 'Expected an application (client) ID such as 00000000-0000-0000-0000-000000000000')
    .nullable()
})

export const SETTING_SECTIONS = {
  appearance: AppearanceShape,
  java: JavaShape,
  game: GameShape,
  downloads: DownloadsShape,
  accounts: AccountsShape
} as const

export type SettingsSection = keyof typeof SETTING_SECTIONS

export const SettingsSchema = z
  .object({ appearance: AppearanceShape, java: JavaShape, game: GameShape, downloads: DownloadsShape, accounts: AccountsShape })
  .superRefine((s, ctx) => {
    if (s.java.minRamMb > s.java.maxRamMb) {
      ctx.addIssue({ code: 'custom', path: ['java', 'minRamMb'], message: 'Minimum memory cannot exceed maximum memory' })
    }
  })
export type Settings = z.infer<typeof SettingsSchema>

export const DEFAULT_SETTINGS: Settings = {
  appearance: { accentPrimary: BRAND_COLORS.primary, accentSecondary: BRAND_COLORS.secondary },
  java: { path: null, minRamMb: 512, maxRamMb: 4096, jvmArgs: '' },
  game: { width: 854, height: 480, fullscreen: false },
  downloads: { concurrency: 8 },
  accounts: { microsoftClientId: null }
}

export const SettingsPatchSchema = z
  .object({
    appearance: AppearanceShape.partial().strict(),
    java: JavaShape.partial().strict(),
    game: GameShape.partial().strict(),
    downloads: DownloadsShape.partial().strict(),
    accounts: AccountsShape.partial().strict()
  })
  .partial()
  .strict()
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>
