import { useEffect, useState, type ReactElement } from 'react'
import { ACTIVE_STATUSES, type DownloadSnapshot } from '@shared/downloads'
import { Button, EmptyState, ErrorState, PageHeader, ProgressBar, Spinner } from '@/components/ui'
import { formatBytes, formatEta } from '@/lib/format'
import { ipcErrorMessage } from '@/lib/ipc-error'

function Row({ d }: { d: DownloadSnapshot }): ReactElement {
  const api = window.velox.downloads
  const pct = d.totalBytes ? (d.receivedBytes / d.totalBytes) * 100 : 0
  const detail =
    d.status === 'downloading'
      ? [
          d.totalBytes ? `${formatBytes(d.receivedBytes)} / ${formatBytes(d.totalBytes)}` : formatBytes(d.receivedBytes),
          d.bytesPerSecond > 0 ? `${formatBytes(d.bytesPerSecond)}/s` : null,
          d.etaSeconds !== null ? `${formatEta(d.etaSeconds)} left` : null
        ].filter(Boolean).join(' · ')
      : d.status === 'completed' && d.skipped
        ? 'Already up to date (verified)'
        : d.status === 'completed' && d.totalBytes
          ? formatBytes(d.totalBytes)
          : d.status === 'verifying'
            ? 'Verifying checksum…'
            : ''

  return (
    <li className="dl-row">
      <div className="dl-main">
        <div className="dl-title">
          <strong>{d.label}</strong>
          <span className={`pill pill-${d.status}`}>{d.status}</span>
        </div>
        <small className="muted">{[d.fileName, d.host].filter(Boolean).join(' · ')}</small>
        {(d.status === 'downloading' || d.status === 'paused' || d.status === 'verifying') && (
          <ProgressBar value={pct} label={`${d.label} progress`} />
        )}
        {d.detail && d.status === 'downloading' && <small className="muted">{d.detail}</small>}
        {detail && <small className="muted">{detail}</small>}
        {d.error && <small className="text-danger" role="alert">{d.error}</small>}
      </div>
      <div className="dl-actions">
        {d.pausable && d.status === 'downloading' && <Button onClick={() => void api.pause(d.id)}>Pause</Button>}
        {d.pausable && d.status === 'paused' && <Button onClick={() => void api.resume(d.id)}>Resume</Button>}
        {(d.status === 'queued' || d.status === 'downloading' || d.status === 'paused') && (
          <Button variant="ghost" onClick={() => void api.cancel(d.id)}>Cancel</Button>
        )}
        {(d.status === 'failed' || d.status === 'cancelled') && <Button onClick={() => void api.retry(d.id)}>Retry</Button>}
      </div>
    </li>
  )
}

export function DownloadsPage(): ReactElement {
  const [items, setItems] = useState<DownloadSnapshot[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    const off = window.velox.downloads.onChanged((list) => live && setItems(list))
    window.velox.downloads
      .list()
      .then((list) => live && (setItems(list), setError(null)))
      .catch((e: unknown) => live && setError(ipcErrorMessage(e)))
    return () => {
      live = false
      off()
    }
  }, [attempt])

  const hasFinished = items?.some((d) => !ACTIVE_STATUSES.includes(d.status)) ?? false

  return (
    <>
      <PageHeader title="Downloads" subtitle="Progress of installs and updates" />
      {error ? (
        <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : !items ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState title="No downloads">Game files, loaders and mods you install will appear here with live progress.</EmptyState>
      ) : (
        <>
          <ul className="dl-list">{items.map((d) => <Row key={d.id} d={d} />)}</ul>
          {hasFinished && <Button onClick={() => void window.velox.downloads.clearFinished()}>Clear finished</Button>}
        </>
      )}
    </>
  )
}
