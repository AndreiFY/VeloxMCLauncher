import { join } from 'node:path'
import { InstanceIdSchema } from '@shared/instances'
import { resolveInside } from '../fs/safe-path'
import type { DataLayout } from '../persistence/layout'

/** Subdirectories created inside every instance's game directory. */
export const GAME_SUBDIRS = [
  'mods',
  'config',
  'resourcepacks',
  'shaderpacks',
  'saves',
  'screenshots',
  'logs',
  'crash-reports'
] as const

export interface InstancePaths {
  /** `<instances>/<uuid>` — owned entirely by this instance. */
  root: string
  /** `<root>/minecraft` — passed to the game as its game directory. */
  gameDir: string
}

/**
 * Directory names are the instance UUID, never the user-visible name, so renames touch no files
 * and no user input can influence a path. The id is validated again here as defence in depth.
 */
export function instancePaths(layout: DataLayout, id: string): InstancePaths {
  const safeId = InstanceIdSchema.parse(id).toLowerCase()
  const root = resolveInside(layout.instances, safeId)
  return { root, gameDir: join(root, 'minecraft') }
}
