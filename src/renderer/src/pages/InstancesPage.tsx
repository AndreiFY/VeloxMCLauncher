import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react'
import { LOADERS, type Instance } from '@shared/instances'
import type { LaunchPhase } from '@shared/launch'
import type { VersionList } from '@shared/versions'
import { ConsolePanel } from '@/components/ConsolePanel'
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner } from '@/components/ui'
import { ipcErrorMessage } from '@/lib/ipc-error'
import { isActive, phaseLabel, useLaunchStates } from '@/lib/use-launch'

function CreateForm({ onCreated }: { onCreated: () => void }): ReactElement {
  const [name, setName] = useState('')
  const [versions, setVersions] = useState<VersionList | null>(null)
  const [versionError, setVersionError] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [version, setVersion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadVersions = useCallback(() => {
    window.velox.versions
      .list()
      .then((v) => { setVersions(v); setVersionError(null); setVersion((cur) => cur || v.latest.release) })
      .catch((e: unknown) => setVersionError(ipcErrorMessage(e)))
  }, [])
  useEffect(loadVersions, [loadVersions])

  const shown = versions?.versions.filter((v) => all || v.type === 'release') ?? []

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await window.velox.instances.create({ name, minecraftVersion: version, loader: 'vanilla' })
      setName('')
      onCreated()
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="New instance">
      {versionError ? (
        <ErrorState message={versionError} onRetry={loadVersions} />
      ) : !versions ? (
        <Spinner label="Loading Minecraft versions" />
      ) : (
        <form className="row" onSubmit={(e) => void submit(e)}>
          <label className="field">Name
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={64} required />
          </label>
          <label className="field">Minecraft version
            <select className="input" value={version} onChange={(e) => setVersion(e.target.value)}>
              {shown.map((v) => <option key={v.id} value={v.id}>{v.id}{v.type !== 'release' ? ` (${v.type.replace('_', ' ')})` : ''}</option>)}
            </select>
          </label>
          <label className="field">Loader
            <select className="input" value="vanilla" onChange={() => {}} aria-describedby="loader-hint">
              {LOADERS.map((l) => <option key={l} value={l} disabled={l !== 'vanilla'}>{l}{l !== 'vanilla' ? ' (not available yet)' : ''}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show snapshots and old versions</label>
          <Button variant="primary" type="submit" disabled={busy || !version}>Create</Button>
        </form>
      )}
      <small id="loader-hint" className="muted">
        Game files are downloaded the first time you press Play.{versions?.stale ? ' Version list is from cache (offline).' : ''}
      </small>
      {error && <small className="text-danger" role="alert">{error}</small>}
    </Card>
  )
}

function PrimaryAction({ phase, onPlay, onStop }: { phase: LaunchPhase | undefined; onPlay: () => void; onStop: () => void }): ReactElement {
  switch (phase) {
    case 'running': return <Button onClick={onStop}>Stop</Button>
    case 'stopping': return <Button disabled>Stopping…</Button>
    case 'preparing': case 'starting': return <Button disabled>Starting…</Button>
    case 'installing': return <Button disabled>Installing…</Button>
    default: return <Button variant="primary" onClick={onPlay}>Play</Button>
  }
}

function InstanceRow({ i, onChanged }: { i: Instance; onChanged: () => void }): ReactElement {
  const states = useLaunchStates()
  const state = states.get(i.id)
  const active = isActive(state)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [showConsole, setShowConsole] = useState(false)

  const run = async (fn: () => Promise<unknown>, refresh = true): Promise<void> => {
    setError(null)
    try {
      await fn()
      if (refresh) onChanged()
    } catch (err) {
      setError(ipcErrorMessage(err))
    }
  }
  const ask = (label: string, initial: string): string | null => window.prompt(label, initial)
  const status = phaseLabel(state)
  const problem = state?.phase === 'crashed' || state?.phase === 'failed'

  return (
    <li className="inst">
      <div className="dl-row">
        <div className="dl-main">
          <div className="dl-title">
            <strong>{i.name}</strong>
            <span className="pill">{i.loader}</span>
            <span className="pill">{i.minecraftVersion}</span>
            {state?.phase === 'running' && <span className="pill pill-downloading">running</span>}
          </div>
          {status && <small className={problem ? 'text-danger' : 'muted'} role={problem ? 'alert' : 'status'}>{status}</small>}
          {error && <small className="text-danger" role="alert">{error}</small>}
        </div>
        <div className="dl-actions">
          <PrimaryAction
            phase={state?.phase}
            onPlay={() => { setShowConsole(true); void run(() => window.velox.instances.launch(i.id), false) }}
            onStop={() => void run(() => window.velox.instances.stop(i.id), false)}
          />
          <Button variant="ghost" onClick={() => setShowConsole((v) => !v)}>{showConsole ? 'Hide console' : 'Console'}</Button>
          <Button disabled={active} onClick={() => { const n = ask('New name', i.name); if (n !== null) void run(() => window.velox.instances.rename(i.id, n)) }}>Rename</Button>
          <Button disabled={active} onClick={() => { const n = ask('Name for the copy', `${i.name} copy`); if (n !== null) void run(() => window.velox.instances.clone(i.id, n)) }}>Clone</Button>
          <Button disabled={active} onClick={() => void run(() => window.velox.instances.repair(i.id), false)} title="Re-download and verify every game file">Repair</Button>
          {confirming ? (
            <>
              <Button onClick={() => void run(() => window.velox.instances.delete(i.id))}>Delete permanently</Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>Keep</Button>
            </>
          ) : (
            <Button variant="ghost" disabled={active} onClick={() => setConfirming(true)}>Delete</Button>
          )}
        </div>
      </div>
      {showConsole && <ConsolePanel instanceId={i.id} />}
    </li>
  )
}

export function InstancesPage(): ReactElement {
  const [items, setItems] = useState<Instance[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    window.velox.instances
      .list()
      .then((list) => { setItems(list); setError(null) })
      .catch((e: unknown) => setError(ipcErrorMessage(e)))
  }, [])
  useEffect(load, [load])

  return (
    <>
      <PageHeader title="Instances" subtitle="Independent Minecraft setups with their own mods, saves and settings" />
      <CreateForm onCreated={load} />
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !items ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState title="No instances yet">Create your first instance above.</EmptyState>
      ) : (
        <ul className="dl-list">{items.map((i) => <InstanceRow key={i.id} i={i} onChanged={load} />)}</ul>
      )}
    </>
  )
}
