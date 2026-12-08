import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react'
import type { Account, SignInEvent, SignInStart } from '@shared/accounts'
import { useSettings } from '@/app/settings-context'
import { SkinFace } from '@/components/SkinFace'
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner } from '@/components/ui'
import { ipcErrorMessage } from '@/lib/ipc-error'

function MicrosoftCard({ onSignedIn }: { onSignedIn: () => void }): ReactElement {
  const { settings } = useSettings()
  const configured = settings.accounts.microsoftClientId !== null
  const [session, setSession] = useState<SignInStart | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(
    () =>
      window.velox.accounts.onSignIn((e: SignInEvent) => {
        setSession((cur) => {
          if (!cur || cur.sessionId !== e.sessionId) return cur
          if (e.status === 'success') { setDone(`Signed in as ${e.account?.username ?? 'your account'}.`); onSignedIn(); return null }
          if (e.status === 'error') { setMessage(e.message ?? 'Sign-in failed.'); return null }
          if (e.status === 'cancelled') return null
          return cur
        })
      }),
    [onSignedIn]
  )

  const start = async (): Promise<void> => {
    setMessage(null)
    setDone(null)
    try {
      setSession(await window.velox.accounts.microsoftStart())
    } catch (e) {
      setMessage(ipcErrorMessage(e))
    }
  }
  const cancel = async (): Promise<void> => {
    if (session) await window.velox.accounts.microsoftCancel(session.sessionId).catch(() => {})
    setSession(null)
  }
  const copy = async (): Promise<void> => {
    if (!session) return
    await navigator.clipboard.writeText(session.userCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Card title="Microsoft account">
      {!configured ? (
        <EmptyState title="Microsoft sign-in is not configured">
          It needs an Azure application (client) ID that Mojang has approved. Enter it under Settings {'\u2192'} Microsoft sign-in.
          Setup steps are in docs/MICROSOFT_AUTH.md.
        </EmptyState>
      ) : session ? (
        <div className="stack" role="status">
          <p>Open the Microsoft sign-in page and enter this code:</p>
          <div className="device-code" aria-label="Sign-in code">{session.userCode}</div>
          <div className="row">
            <Button variant="primary" onClick={() => void window.velox.app.openExternal(session.verificationUri)}>Open {new URL(session.verificationUri).host}</Button>
            <Button onClick={() => void copy()}>{copied ? 'Copied' : 'Copy code'}</Button>
            <Button variant="ghost" onClick={() => void cancel()}>Cancel</Button>
          </div>
          <small className="muted">Waiting for you to finish signing in... The launcher never sees your Microsoft password.</small>
        </div>
      ) : (
        <div className="stack">
          <p className="muted">Sign in with the Microsoft account that owns Minecraft: Java Edition.</p>
          <div className="row"><Button variant="primary" onClick={() => void start()}>Sign in with Microsoft</Button></div>
        </div>
      )}
      {message && <small className="text-danger" role="alert">{message}</small>}
      {done && <small className="text-ok" role="status">{done}</small>}
    </Card>
  )
}

function AccountRow({ a, onAct }: { a: Account; onAct: (fn: () => Promise<unknown>) => void }): ReactElement {
  const [confirm, setConfirm] = useState(false)
  return (
    <li className="dl-row">
      <SkinFace accountId={a.id} label={a.username} />
      <div className="dl-main">
        <div className="dl-title">
          <strong>{a.username}</strong>
          <span className={`pill ${a.type === 'microsoft' ? 'pill-completed' : ''}`}>{a.type === 'offline' ? 'Offline' : 'Microsoft'}</span>
          {a.active && <span className="pill pill-downloading">Active</span>}
          {a.needsSignIn && <span className="pill pill-failed">Sign-in required</span>}
        </div>
        <small className={a.needsSignIn ? 'text-danger' : 'muted'}>
          {a.needsSignIn
            ? 'Your Microsoft session expired. Sign in again with this account to keep using it.'
            : a.type === 'offline' ? 'Local profile \u2014 not a Minecraft account' : 'Verified Minecraft: Java Edition owner'}
        </small>
      </div>
      <div className="dl-actions">
        {!a.active && !a.needsSignIn && <Button onClick={() => onAct(() => window.velox.accounts.setActive(a.id))}>Use this profile</Button>}
        {confirm ? (
          <>
            <Button onClick={() => onAct(() => window.velox.accounts.remove(a.id))}>{a.type === 'microsoft' ? 'Sign out and remove' : 'Remove'}</Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
          </>
        ) : (
          <Button variant="ghost" onClick={() => setConfirm(true)}>{a.type === 'microsoft' ? 'Sign out' : 'Remove'}</Button>
        )}
      </div>
    </li>
  )
}

export function AccountsPage(): ReactElement {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [username, setUsername] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const load = useCallback(() => {
    window.velox.accounts.list().then((l) => { setAccounts(l); setError(null) }).catch((e: unknown) => setError(ipcErrorMessage(e)))
  }, [])
  useEffect(load, [load])

  const act = (fn: () => Promise<unknown>): void => {
    fn().then(() => { setFormError(null); load() }).catch((e: unknown) => setFormError(ipcErrorMessage(e)))
  }
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    act(async () => { await window.velox.accounts.createOffline(username); setUsername('') })
  }

  return (
    <>
      <PageHeader title="Accounts" subtitle="Choose which profile the game starts with" />
      <MicrosoftCard onSignedIn={load} />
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
      {error ? <ErrorState message={error} onRetry={load} /> : !accounts ? <Spinner /> : accounts.length === 0 ? (
        <EmptyState title="No accounts yet">Sign in with Microsoft or add an offline profile to be able to press Play.</EmptyState>
      ) : (
        <ul className="dl-list">{accounts.map((a) => <AccountRow key={a.id} a={a} onAct={act} />)}</ul>
      )}
    </>
  )
}
