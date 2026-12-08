type Level = 'debug' | 'info' | 'warn' | 'error'
const SECRET_KEYS = /token|secret|password|authorization|key/i

function redact(meta: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(meta).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '[redacted]' : v])
  )
}

function emit(level: Level, event: string, meta: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ t: new Date().toISOString(), level, event, ...redact(meta) })
  ;(level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line)
}

/** Structured logger. File sink and rotation arrive with the persistence layer (Phase 2). */
export const log = {
  debug: (e: string, m?: Record<string, unknown>) => emit('debug', e, m),
  info: (e: string, m?: Record<string, unknown>) => emit('info', e, m),
  warn: (e: string, m?: Record<string, unknown>) => emit('warn', e, m),
  error: (e: string, m?: Record<string, unknown>) => emit('error', e, m)
}
