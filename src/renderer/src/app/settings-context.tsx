import { createContext, useCallback, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react'
import type { Settings, SettingsPatch } from '@shared/settings'
import { ErrorState, Spinner } from '@/components/ui'
import { ipcErrorMessage } from '@/lib/ipc-error'
import { applyAccent } from './accent'

interface SettingsContextValue {
  settings: Settings
  /** Resolves with the saved settings; rejects with a user-readable Error when invalid. */
  update(patch: SettingsPatch): Promise<void>
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }): ReactElement {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    window.velox.settings
      .get()
      .then((s) => live && (setSettings(s), setError(null)))
      .catch((e: unknown) => live && setError(ipcErrorMessage(e)))
    return () => {
      live = false
    }
  }, [attempt])

  useEffect(() => {
    if (settings) applyAccent(settings.appearance.accentPrimary, settings.appearance.accentSecondary)
  }, [settings])

  const update = useCallback(async (patch: SettingsPatch): Promise<void> => {
    try {
      setSettings(await window.velox.settings.update(patch))
    } catch (e) {
      throw new Error(ipcErrorMessage(e))
    }
  }, [])

  if (error) return <div className="content"><ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} /></div>
  if (!settings) return <div className="content"><Spinner label="Loading settings" /></div>
  return <SettingsContext.Provider value={{ settings, update }}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider')
  return ctx
}
