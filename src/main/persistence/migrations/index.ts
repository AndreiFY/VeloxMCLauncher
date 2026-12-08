import type { Migration } from '../migrator'
import { initial } from './001-initial'

/** Append only. Never edit a shipped migration. */
export const migrations: readonly Migration[] = [initial]
