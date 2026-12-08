import { z } from 'zod'

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a #RRGGBB color')

/** Official VeloxMC brand colors: the defaults, always restorable. */
export const BRAND_COLORS = { primary: '#58D6FF', secondary: '#9DEAFF' } as const

// Section "base" objects carry defaults; cross-field rules live on the top-level schema so that
// partial patches can be derived from the bases.
export const AppearanceBase = z.object({
  accentPrimary: hex.default(BRAND_COLORS.primary),
  accentSecondary: hex.default(BRAND_COLORS.secondary)
})

export const JavaBase = z.object({
  /** Absolute path to a java executable, or null for automatic selection. */
  path: z.string().max(1024).nullable().default(null),
  minRamMb: z.number().int().min(128).max(1_048_576).default(512),
  maxRamMb: z.number().int().min(256).max(1_048_576).default(4096),
  jvmArgs: z.string().max(4000).default('')
})

export const GameBase = z.object({
  width: z.number().int().min(320).max(16_384).default(854),
  height: z.number().int().min(240).max(16_384).default(480),
  fullscreen: z.boolean().default(false)
})

export const DownloadsBase = z.object({
  concurrency: z.number().int().min(1).max(16).default(4)
})

export const SETTING_SECTIONS = {
  appearance: AppearanceBase,
  java: JavaBase,
  game: GameBase,
  downloads: DownloadsBase
} as const

export type SettingsSection = keyof typeof SETTING_SECTIONS

export const SettingsSchema = z
  .object({
    appearance: AppearanceBase,
    java: JavaBase,
    game: GameBase,
    downloads: DownloadsBase
  })
  .superRefine((s, ctx) => {
    if (s.java.minRamMb > s.java.maxRamMb) {
      ctx.addIssue({ code: 'custom', path: ['java', 'minRamMb'], message: 'Minimum memory cannot exceed maximum memory' })
    }
  })
export type Settings = z.infer<typeof SettingsSchema>

export const SettingsPatchSchema = z
  .object({
    appearance: AppearanceBase.partial().strict(),
    java: JavaBase.partial().strict(),
    game: GameBase.partial().strict(),
    downloads: DownloadsBase.partial().strict()
  })
  .partial()
  .strict()
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>
