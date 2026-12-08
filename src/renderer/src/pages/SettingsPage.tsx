import { useEffect, useState, type FormEvent, type ReactElement } from 'react'
import type { AppInfo } from '@shared/ipc'
import type { JavaInstall } from '@shared/java'
import type { SettingsPatch } from '@shared/settings'
import { useSettings } from '@/app/settings-context'
import { BRAND } from '@/app/accent'
import { Button, Card, ErrorState, PageHeader, Spinner } from '@/components/ui'
import { ipcErrorMessage } from '@/lib/ipc-error'

/** Saves a patch and shows the validation message from main if it is rejected. */
function useSave(): { save(patch: SettingsPatch): Promise<boolean>; error: string | null; saved: boolean } {
  const { update } = useSettings()
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const save = async (patch: SettingsPatch): Promise<boolean> => {
    try {
      await update(patch)
      setError(null)
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setSaved(false)
      return false
    }
  }
  return { save, error, saved }
}

function Status({ error, saved }: { error: string | null; saved: boolean }): ReactElement | null {
  if (error) return <small className="text-danger" role="alert">{error}</small>
  if (saved) return <small className="text-ok" role="status">Saved</small>
  return null
}

function AppearanceCard(): ReactElement {
  const { settings } = useSettings()
  const { save, error, saved } = useSave()
  const { accentPrimary, accentSecondary } = settings.appearance
  const isBrand = accentPrimary === BRAND.primary && accentSecondary === BRAND.secondary
  return (
    <Card title="Accent color">
      <p className="muted">The official VeloxMC colors are the default. Custom colors never replace them; you can restore them at any time.</p>
      <div className="row">
        <label className="field">Primary
          <input type="color" value={accentPrimary} onChange={(e) => void save({ appearance: { accentPrimary: e.target.value } })} />
        </label>
        <label className="field">Secondary
          <input type="color" value={accentSecondary} onChange={(e) => void save({ appearance: { accentSecondary: e.target.value } })} />
        </label>
        <Button disabled={isBrand} onClick={() => void save({ appearance: { accentPrimary: BRAND.primary, accentSecondary: BRAND.secondary } })}>
          Restore VeloxMC colors
        </Button>
      </div>
      <Status error={error} saved={saved} />
    </Card>
  )
}

function MicrosoftCard(): ReactElement {
  const { settings } = useSettings()
  const { save, error, saved } = useSave()
  const current = settings.accounts.microsoftClientId
  const [value, setValue] = useState(current ?? '')
  const open = (url: string): void => void window.velox.app.openExternal(url)
  return (
    <Card title="Microsoft sign-in">
      <p className="muted">
        Microsoft sign-in needs an Azure application (client) ID that <strong>Mojang has approved</strong> for Minecraft.
        Without approval the final step is rejected. This is an identifier, not a secret. See docs/MICROSOFT_AUTH.md for the steps.
      </p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save({ accounts: { microsoftClientId: value.trim() === '' ? null : value.trim() } }) }}>
        <label className="field">Application (client) ID
          <input className="input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" spellCheck={false} />
        </label>
        <div className="row">
          <Button variant="primary" type="submit">Save</Button>
          <Button type="button" onClick={() => open('https://aka.ms/mce-reviewappid')}>Request Mojang approval</Button>
          <Status error={error} saved={saved} />
        </div>
      </form>
    </Card>
  )
}

function JavaDetector({ onUse }: { onUse: (path: string) => void }): ReactElement {
  const [found, setFound] = useState<JavaInstall[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const detect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try { setFound(await window.velox.java.list()) } catch (e) { setError(ipcErrorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <div className="stack">
      <div className="row">
        <Button type="button" onClick={() => void detect()} disabled={busy}>{busy ? 'Detecting…' : 'Detect installed Java'}</Button>
        <small className="muted">Minecraft downloads the exact Java it needs automatically when this is left on Automatic.</small>
      </div>
      {error && <small className="text-danger" role="alert">{error}</small>}
      {found && found.length === 0 && <small className="muted">No Java installation found on this computer.</small>}
      {found && found.length > 0 && (
        <ul className="plain-list">
          {found.map((j) => (
            <li key={j.path}>
              <strong>Java {j.major}</strong> <small className="muted">{j.vendor ?? 'unknown vendor'} · {j.version} · {j.path}</small>{' '}
              <button type="button" className="link-btn" onClick={() => onUse(j.path)}>Use</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function JavaCard(): ReactElement {
  const { settings } = useSettings()
  const { save, error, saved } = useSave()
  const j = settings.java
  const [path, setPath] = useState(j.path ?? '')
  const [min, setMin] = useState(String(j.minRamMb))
  const [max, setMax] = useState(String(j.maxRamMb))
  const [args, setArgs] = useState(j.jvmArgs)

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    void save({ java: { path: path.trim() === '' ? null : path.trim(), minRamMb: Number(min), maxRamMb: Number(max), jvmArgs: args } })
  }
  return (
    <Card title="Java & memory (defaults for all instances)">
      <form className="stack" onSubmit={submit}>
        <label className="field">Java executable (leave empty for automatic selection)
          <input className="input" value={path} onChange={(e) => setPath(e.target.value)} placeholder="Automatic" />
        </label>
        <JavaDetector onUse={setPath} />
        <div className="row">
          <label className="field">Minimum memory (MB)
            <input className="input" type="number" min={128} value={min} onChange={(e) => setMin(e.target.value)} />
          </label>
          <label className="field">Maximum memory (MB)
            <input className="input" type="number" min={256} value={max} onChange={(e) => setMax(e.target.value)} />
          </label>
        </div>
        <label className="field">JVM arguments
          <input className="input" value={args} onChange={(e) => setArgs(e.target.value)} placeholder="-XX:+UseG1GC" />
        </label>
        <div className="row"><Button variant="primary" type="submit">Save</Button><Status error={error} saved={saved} /></div>
      </form>
    </Card>
  )
}

function GameCard(): ReactElement {
  const { settings } = useSettings()
  const { save, error, saved } = useSave()
  const g = settings.game
  const [w, setW] = useState(String(g.width))
  const [h, setH] = useState(String(g.height))
  return (
    <Card title="Game window">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save({ game: { width: Number(w), height: Number(h) } }) }}>
        <div className="row">
          <label className="field">Width
            <input className="input" type="number" value={w} onChange={(e) => setW(e.target.value)} />
          </label>
          <label className="field">Height
            <input className="input" type="number" value={h} onChange={(e) => setH(e.target.value)} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={g.fullscreen} onChange={(e) => void save({ game: { fullscreen: e.target.checked } })} />
          Start in fullscreen
        </label>
        <div className="row"><Button variant="primary" type="submit">Save</Button><Status error={error} saved={saved} /></div>
      </form>
    </Card>
  )
}

function DownloadsCard(): ReactElement {
  const { settings } = useSettings()
  const { save, error, saved } = useSave()
  const [n, setN] = useState(String(settings.downloads.concurrency))
  return (
    <Card title="Downloads">
      <form className="row" onSubmit={(e) => { e.preventDefault(); void save({ downloads: { concurrency: Number(n) } }) }}>
        <label className="field">Simultaneous downloads (1–16)
          <input className="input" type="number" min={1} max={16} value={n} onChange={(e) => setN(e.target.value)} />
        </label>
        <Button variant="primary" type="submit">Save</Button>
        <Status error={error} saved={saved} />
      </form>
    </Card>
  )
}

function AboutCard(): ReactElement {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    window.velox.app.getInfo()
      .then((i) => live && (setInfo(i), setError(null)))
      .catch((e: unknown) => live && setError(ipcErrorMessage(e)))
    return () => { live = false }
  }, [attempt])
  return (
    <Card title="About">
      {error ? <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} /> : !info ? <Spinner /> : (
        <dl className="kv">
          <dt>Version</dt><dd>{info.version}</dd>
          <dt>Platform</dt><dd>{info.platform} ({info.arch})</dd>
          <dt>Electron</dt><dd>{info.electron}</dd>
          <dt>Chromium</dt><dd>{info.chrome}</dd>
          <dt>Node</dt><dd>{info.node}</dd>
        </dl>
      )}
    </Card>
  )
}

export function SettingsPage(): ReactElement {
  return (
    <>
      <PageHeader title="Settings" subtitle="Saved locally in the launcher database" />
      <div className="grid">
        <AppearanceCard />
        <JavaCard />
        <GameCard />
        <MicrosoftCard />
        <DownloadsCard />
        <AboutCard />
      </div>
    </>
  )
}
