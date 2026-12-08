import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'md' | 'lg'
}

export function Button({ variant = 'secondary', size = 'md', className = '', ...rest }: ButtonProps): ReactElement {
  return <button className={`btn btn-${variant} btn-${size} ${className}`} {...rest} />
}

export function Card({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }): ReactElement {
  return (
    <section className="card">
      {(title || action) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  )
}

/** Honest empty state: says what is missing and, if applicable, why it is not available yet. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }): ReactElement {
  return (
    <div className="empty" role="status">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }): ReactElement {
  return (
    <div className="error-state" role="alert">
      <strong>Something went wrong</strong>
      <p>{message}</p>
      {onRetry && <Button onClick={onRetry}>Retry</Button>}
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }): ReactElement {
  return <div className="spinner" role="status" aria-label={label} />
}

export function ProgressBar({ value, label }: { value: number; label: string }): ReactElement {
  const pct = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className="progress-fill" style={{ width: `${pct}%` }} />
    </div>
  )
}

export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }): ReactElement {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </header>
  )
}
