import type { Migration } from '../migrator'
import { initial } from './001-initial'
import { accounts } from './002-accounts'
import { microsoftAccounts } from './003-microsoft-accounts'

/** Append only. Never edit a shipped migration. */
export const migrations: readonly Migration[] = [initial, accounts, microsoftAccounts]
