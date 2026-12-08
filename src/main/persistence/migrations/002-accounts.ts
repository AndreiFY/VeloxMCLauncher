import type { Migration } from '../migrator'

/**
 * Account metadata only. Secrets (Microsoft refresh tokens, Phase 4) live in the SecretVault, never here.
 * Offline accounts are local profiles with a locally derived UUID.
 */
export const accounts: Migration = {
  version: 2,
  name: 'accounts',
  up(db) {
    db.exec(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('offline','microsoft')),
        username TEXT NOT NULL,
        uuid TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
        created_at INTEGER NOT NULL
      ) STRICT;
      CREATE UNIQUE INDEX accounts_one_active ON accounts(active) WHERE active = 1;
      CREATE UNIQUE INDEX accounts_offline_name ON accounts(lower(username)) WHERE type = 'offline';
    `)
  }
}
