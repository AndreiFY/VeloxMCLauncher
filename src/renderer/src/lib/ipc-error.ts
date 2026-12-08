/** Extracts the human-readable part of an error thrown by an IPC call ("USER: …", "VALIDATION: …"). */
export function ipcErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const match = /(?:VALIDATION|USER): (.+)$/s.exec(raw)
  if (match?.[1]) return match[1]
  if (/FORBIDDEN/.test(raw)) return 'Request rejected.'
  return 'Something went wrong. Check the launcher logs for details.'
}
