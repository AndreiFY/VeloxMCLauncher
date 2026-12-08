import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react'
import type { Instance } from '@shared/instances'
import { Button, Card, EmptyState, ErrorState, Spinner } from '@/components/ui'
import { Icon } from '@/components/Icon'
import { ipcErrorMessage } from '@/lib/ipc-error'
import { isActive, phaseLabel, useLaunchStates } from '@/lib/use-launch'

const SELECTED_KEY = 'velox.home.selectedInstance'

export function HomePage(): ReactElement {
  const [instances, setInstances] = useState<Instance[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string>(() => localStorage.getItem(SELECTED_KEY) ?? '')
  const states = useLaunchStates()

  const load = useCallback(() => {
    window.velox.instances.list().then((l) => { setInstances(l); setError(null) }).catch((e: unknown) => setError(ipcErrorMessage(e)))
  }, [])
  useEffect(load, [load])
  // Keep "recently played" fresh when a game starts or ends.
  useEffect(() => window.velox.launch.onChanged(load), [load])

  const selected = useMemo(
    () => instances?.find((i) => i.id === selectedId) ?? instances?.[0] ?? null, // list is ordered by last played
    [instances, selectedId]
  )
  const state = selected ? states.get(selected.id) : undefined
  const busy = isActive(state)
  const recent = instances?.filter((i) => i.lastPlayedAt !== null).slice(0, 5) ?? []

  const play = async (): Promise<void> => {
    if (!selected) return
    setLaunchError(null)
    try {
      await window.velox.instances.launch(selected.id)
    } catch (e) {
      setLaunchError(ipcErrorMessage(e))
    }
  }
  const choose = (id: string): void => { setSelectedId(id); localStorage.setItem(SELECTED_KEY, id) }

  const playLabel = state?.phase === 'running' ? 'RUNNING' : busy ? '…' : 'PLAY'
  const status = phaseLabel(state)

  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">VeloxMC Launcher</p>
          <h1>Welcome back</h1>
          <p className="muted">Play any Minecraft version, on any server.</p>
        </div>
        <div className="hero-play">
          {instances && instances.length > 0 && (
            <label className="field">Instance
              <select className="input" value={selected?.id ?? ''} onChange={(e) => choose(e.target.value)} disabled={busy}>
                {instances.map((i) => <option key={i.id} value={i.id}>{i.name} — {i.minecraftVersion}</option>)}
              </select>
            </label>
          )}
          <Button variant="primary" size="lg" disabled={!selected || busy} onClick={() => void play()} aria-describedby="play-hint">
            <Icon name="play" size={18} /> {playLabel}
          </Button>
          <small id="play-hint" className={launchError || state?.phase === 'crashed' || state?.phase === 'failed' ? 'text-danger' : 'muted'} role="status">
            {launchError ?? (status || (selected ? `Launches “${selected.name}” (Minecraft ${selected.minecraftVersion})` : 'Create an instance to play'))}
          </small>
        </div>
      </section>

      <div className="grid">
        <Card title="Featured instance">
          {error ? <ErrorState message={error} onRetry={load} /> : !instances ? <Spinner /> : !selected ? (
            <EmptyState title="No instances yet">Create one on the Instances page.</EmptyState>
          ) : (
            <dl className="kv">
              <dt>Name</dt><dd>{selected.name}</dd>
              <dt>Minecraft</dt><dd>{selected.minecraftVersion}</dd>
              <dt>Loader</dt><dd>{selected.loader}</dd>
              <dt>Last played</dt><dd>{selected.lastPlayedAt ? new Date(selected.lastPlayedAt).toLocaleString() : 'Never'}</dd>
            </dl>
          )}
        </Card>
        <Card title="Recently played">
          {recent.length === 0 ? <EmptyState title="Nothing played yet" /> : (
            <ul className="plain-list">
              {recent.map((i) => (
                <li key={i.id}><button className="link-btn" onClick={() => choose(i.id)}>{i.name}</button> <small className="muted">{i.minecraftVersion} · {new Date(i.lastPlayedAt!).toLocaleDateString()}</small></li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="VeloxMC announcements">
          <EmptyState title="No news source configured">An announcements feed URL has not been provided.</EmptyState>
        </Card>
        <Card title="Featured server">
          <EmptyState title="No server configured">Live status is only shown when a real query is possible.</EmptyState>
        </Card>
        <Card title="Recently installed modpacks">
          <EmptyState title="No modpacks installed" />
        </Card>
        <Card title="Downloads & updates">
          <EmptyState title="Progress is shown on the Downloads page">Game files and Java download there when you press Play.</EmptyState>
        </Card>
      </div>
    </>
  )
}
