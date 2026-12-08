import { useEffect, useState } from 'react'
import { ACTIVE_PHASES, type LaunchState } from '@shared/launch'

/** Live launch state per instance id. */
export function useLaunchStates(): Map<string, LaunchState> {
  const [states, setStates] = useState<Map<string, LaunchState>>(new Map())
  useEffect(() => {
    let live = true
    const apply = (list: LaunchState[]): void => { if (live) setStates(new Map(list.map((s) => [s.instanceId, s]))) }
    void window.velox.launch.states().then(apply).catch(() => {})
    const off = window.velox.launch.onChanged(apply)
    return () => { live = false; off() }
  }, [])
  return states
}

export const isActive = (s: LaunchState | undefined): boolean => !!s && ACTIVE_PHASES.includes(s.phase)

export function phaseLabel(s: LaunchState | undefined): string {
  if (!s) return ''
  switch (s.phase) {
    case 'preparing': return 'Preparing…'
    case 'installing': return s.message ?? 'Installing…'
    case 'starting': return 'Starting…'
    case 'running': return 'Running'
    case 'stopping': return 'Stopping…'
    case 'exited': return 'Closed'
    case 'crashed': return s.message ?? 'Crashed'
    case 'failed': return s.message ?? 'Failed to start'
  }
}
