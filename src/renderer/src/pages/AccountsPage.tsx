import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react'
import type { Account } from '@shared/accounts'
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner } from '@/components/ui'
import { ipcErrorMessage } from '@/lib/ipc-error'

export function AccountsPage(): ReactElement {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [username, setUsername] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const load = useCallback(() => {
    window.velox.accounts.list().then((l) => { setAccounts(l); setError(null) }).catch((e: unknown) => setError(ipcErrorMessage(e)))
  }, [])
  useEffect(load, [load])

  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    try { await fn(); setFormError(null); load() } catch (e) { setFormError(ipcErrorMessage(e)) }
  }
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    void act(async () => { await window.velox.accounts.createOffline(username); setUsername('') })
  }

  return (
    <>
      <PageHeader title="Accounts" subtitle="Choose which profile the game starts with" />
      <Card title="Offline profile">
        <p className="muted">
          Offline profiles are local names for testing and for servers that allow offline play. They are{' '}
          <strong>not</strong> Minecraft accounts and cannot join online-mode servers or use Mojang services.
        </p>
        <form className="row" onSubmit={submit}>
          <label className="field">Username
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={16} required />
          </label>
          <Button variant="primary" type="submit">Add offline profile</Button>
        </form>
        {formError && <small className="text-danger" role="alert">{formError}</small>}
      </Card>
      <Card title="Microsoft account">
        <EmptyState title="Not implemented yet">Microsoft sign-in is planned for Phase 4.</EmptyState>
      </Card>
      {error ? <ErrorState message={error} onRetry={load} /> : !accounts ? <Spinner /> : accounts.length === 0 ? (
        <EmptyState title="No accounts yet">Add an offline profile above to be able to press Play.</EmptyState>
      ) : (
        <ul className="dl-list">
          {accounts.map((a) => (
            <li key={a.id} className="dl-row">
              <div className="dl-main">
                <div className="dl-title">
                  <strong>{a.username}</strong>
                  <span className="pill">{a.type === 'offline' ? 'Offline' : 'Microsoft'}</span>
                  {a.active && <span className="pill pill-completed">Active</span>}
                </div>
                <small className="muted">{a.type === 'offline' ? 'Local profile — not a Minecraft account' : a.uuid}</small>
              </div>
              <div className="dl-actions">
                {!a.active && <Button onClick={() => void act(() => window.velox.accounts.setActive(a.id))}>Use this profile</Button>}
                <Button variant="ghost" onClick={() => void act(() => window.velox.accounts.remove(a.id))}>Remove</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
