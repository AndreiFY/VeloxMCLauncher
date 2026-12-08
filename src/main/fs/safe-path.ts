import { isAbsolute, relative, resolve, sep } from 'node:path'

export class PathEscapeError extends Error {
  constructor(base: string, target: string) {
    super(`Path escapes its allowed directory: ${target} (base ${base})`)
    this.name = 'PathEscapeError'
  }
}

/** True if `child` is `parent` or located beneath it (lexical check, no symlink resolution). */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child))
  if (rel === '') return true
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** Resolve `segments` under `base`, throwing if the result leaves `base`. Rejects NUL bytes. */
export function resolveInside(base: string, ...segments: string[]): string {
  for (const s of segments) if (s.includes('\0')) throw new PathEscapeError(base, s)
  const target = resolve(base, ...segments)
  if (!isInside(base, target)) throw new PathEscapeError(base, target)
  return target
}
