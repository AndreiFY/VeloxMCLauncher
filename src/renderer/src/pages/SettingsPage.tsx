import { useEffect, useState, type ReactElement } from 'react'
import type { AppInfo } from '@shared/ipc'
import { BRAND, loadAccent, saveAccent, type Accent } from '@/app/accent'
import { Button, Card, ErrorState, PageHeader, Spinner } from '@/components/ui'

function AboutCard(): ReactElement {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    window.velox.app
      .getInfo()
      .then((i) => live && (setInfo(i), setError(null)))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Unknown error'))
    return () => {
      live = false
    }
  }, [attempt])

  return (
    <Card title="About">
      {error ? (
        <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : !info ? (
        <Spinner />
      ) : (
        <>
          <dl className="kv">
            <dt>Version</dt><dd>{info.version}</dd>
            <dt>Platform</dt><dd>{info.platform} ({info.arch})</dd>
            <dt>Electron</dt><dd>{info.electron}</dd>
            <dt>Chromium</dt><dd>{info.chrome}</dd>
            <dt>Node</dt><dd>{info.node}</dd>
          </dl>
          <Button onClick={() => void window.velox.app.openExternal('https://modrinth.com')}>Open Modrinth</Button>
        </>
      )}
    </Card>
  )
}

function AppearanceCard(): ReactElement {
  const [accent, setAccent] = useState<Accent>(loadAccent)
  const update = (next: Accent): void => {
    setAccent(next)
    saveAccent(next)
  }
  const isBrand = accent.primary === BRAND.primary && accent.secondary === BRAND.secondary

  return (
    <Card title="Accent color">
      <p className="muted">The official VeloxMC colors are the default. Custom colors never replace them; you can restore them at any time.</p>
      <div className="row">
        <label className="field">Primary
          <input type="color" value={accent.primary} onChange={(e) => update({ ...accent, primary: e.target.value })} />
        </label>
        <label className="field">Secondary
          <input type="color" value={accent.secondary} onChange={(e) => update({ ...accent, secondary: e.target.value })} />
        </label>
        <Button disabled={isBrand} onClick={() => update({ ...BRAND })}>Restore VeloxMC colors</Button>
      </div>
    </Card>
  )
}

export function SettingsPage(): ReactElement {
  return (
    <>
      <PageHeader title="Settings" subtitle="Appearance is stored locally for now; full settings persistence arrives in Phase 2." />
      <div className="grid">
        <AppearanceCard />
        <AboutCard />
      </div>
    </>
  )
}
