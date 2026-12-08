import type { Migration } from '../migrator'

/** Microsoft account metadata. The refresh token is NOT stored here (SecretVault only). */
export const microsoftAccounts: Migration = {
  version: 3,
  name: 'microsoft-accounts',
  up(db) {
    db.exec(`
      ALTER TABLE accounts ADD COLUMN needs_signin INTEGER NOT NULL DEFAULT 0 CHECK (needs_signin IN (0,1));
      ALTER TABLE accounts ADD COLUMN skin_url TEXT;
      -- Signing in again as the same Minecraft profile updates the existing row.
      CREATE UNIQUE INDEX accounts_microsoft_uuid ON accounts(uuid) WHERE type = 'microsoft';
    `)
  }
}
