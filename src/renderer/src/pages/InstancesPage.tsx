import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react'
import { LOADERS, type Instance } from '@shared/instances'
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner } from '@/components/ui'
import { ipcErrorMessage } from '@/lib/ipc-error'

function CreateForm({ onCreated }: { onCreated: () => void }): ReactElement {
  const [name, setName] = useState('')
  const [version, setVersion] = useState('')
  const [loader, setLoader] = useState<Instance['loader']>('vanilla')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await window.velox.instances.create({ name, minecraftVersion: version, loader })
      setName('')
      setVersion('')
      onCreated()
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="New instance">
      <form className="row" onSubmit={(e) => void submit(e)}>
        <label className="field">Name
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={64} required />
        </label>
        <label className="field">Minecraft version
          <input className="input" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="e.g. 1.21.4" required />
        </label>
        <label className="field">Loader
          <select className="input" value={loader} onChange={(e) => setLoader(e.target.value as Instance['loader'])}>
            {LOADERS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
        <Button variant="primary" type="submit" disabled={busy}>Create</Button>
      </form>
      <small className="muted">
        Creates the instance folder and settings. The version is only checked for a valid format until the
        Minecraft version manager lands; installing the game files comes with the Minecraft engine.
      </small>
      {error && <small className="text-danger" role="alert">{error}</small>}
    </Card>
  )
}

function InstanceRow({ i, onChanged }: { i: Instance; onChanged: () => void }): ReactElement {
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setError(null)
    try {
      await fn()
      onChanged()
    } catch (err) {
      setError(ipcErrorMessage(err))
    }
  }
  const ask = (label: string, initial: string): string | null => {
    const v = window.prompt(label, initial)
    return v === null ? null : v
  }

  return (
    <li className="dl-row">
      <div className="dl-main">
        <div className="dl-title">
          <strong>{i.name}</strong>
          <span className="pill">{i.loader}</span>
          <span className="pill">{i.minecraftVersion}</span>
        </div>
        <small className="muted">Created {new Date(i.createdAt).toLocaleString()}</small>
        {error && <small className="text-danger" role="alert">{error}</small>}
      </div>
      <div className="dl-actions">
        <Button onClick={() => { const n = ask('New name', i.name); if (n !== null) void run(() => window.velox.instances.rename(i.id, n)) }}>Rename</Button>
        <Button onClick={() => { const n = ask('Name for the copy', `${i.name} copy`); if (n !== null) void run(() => window.velox.instances.clone(i.id, n)) }}>Clone</Button>
        {confirming ? (
          <>
            <Button onClick={() => void run(() => window.velox.instances.delete(i.id))}>Delete permanently</Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Keep</Button>
          </>
        ) : (
          <Button variant="ghost" onClick={() => setConfirming(true)}>Delete</Button>
        )}
      </div>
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
