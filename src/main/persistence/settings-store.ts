import { log } from '../app/logger'
import {
  DEFAULT_SETTINGS,
  SETTING_SECTIONS,
  SettingsPatchSchema,
  SettingsSchema,
  type Settings,
  type SettingsPatch,
  type SettingsSection
} from '@shared/settings'
import { transaction, type Database } from './database'

type Listener = (settings: Settings) => void

/** Persists one JSON row per section. Reads fall back to defaults per section if a row is unreadable. */
export class SettingsStore {
  private readonly listeners = new Set<Listener>()

  constructor(private readonly db: Database) {}

  get(): Settings {
    const rows = this.db.prepare('SELECT section, value FROM settings').all() as { section: string; value: string }[]
    const stored = new Map(rows.map((r) => [r.section, r.value]))
    const raw: Record<string, unknown> = {}
    for (const section of Object.keys(SETTING_SECTIONS) as SettingsSection[]) {
      raw[section] = this.readSection(section, stored.get(section))
    }
    const parsed = SettingsSchema.safeParse(raw)
    if (parsed.success) return parsed.data
    log.warn('settings.invalid_combination_using_defaults', { issues: parsed.error.issues.length })
    return structuredClone(DEFAULT_SETTINGS)
  }

  /** Validates the patch and the merged result, then persists atomically. Throws on invalid input. */
  update(patchInput: unknown): Settings {
    const patch: SettingsPatch = SettingsPatchSchema.parse(patchInput)
    const current = this.get()
    const merged = {
      appearance: { ...current.appearance, ...patch.appearance },
      java: { ...current.java, ...patch.java },
      game: { ...current.game, ...patch.game },
      downloads: { ...current.downloads, ...patch.downloads }
    }
    const next = SettingsSchema.parse(merged)

    const upsert = this.db.prepare(
      'INSERT INTO settings (section, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(section) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
    transaction(this.db, () => {
      for (const section of Object.keys(patch) as SettingsSection[]) {
        upsert.run(section, JSON.stringify(next[section]), Date.now())
      }
    })
    for (const listener of this.listeners) listener(next)
    return next
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Stored section merged over defaults, so fields added in later versions get sane values. */
  private readSection(section: SettingsSection, json: string | undefined): unknown {
    const defaults = DEFAULT_SETTINGS[section]
    if (json === undefined) return defaults
    try {
      const result = SETTING_SECTIONS[section].safeParse({ ...defaults, ...(JSON.parse(json) as object) })
      if (result.success) return result.data
      log.warn('settings.section_invalid_using_defaults', { section })
    } catch {
      log.warn('settings.section_unreadable_using_defaults', { section })
    }
    return defaults
  }
}
