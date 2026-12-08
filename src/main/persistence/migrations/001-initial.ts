import type { Migration } from '../migrator'

export const initial: Migration = {
  version: 1,
  name: 'initial',
  up(db) {
    db.exec(`
      CREATE TABLE settings (
        section TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      ) STRICT;

      -- Per-instance overrides of global settings are nullable: NULL means "use global".
      CREATE TABLE instances (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        minecraft_version TEXT NOT NULL,
        loader TEXT NOT NULL CHECK (loader IN ('vanilla','fabric','quilt','forge','neoforge')),
        loader_version TEXT,
        icon TEXT,
        java_path TEXT,
        min_ram_mb INTEGER,
        max_ram_mb INTEGER,
        jvm_args TEXT,
        width INTEGER,
        height INTEGER,
        fullscreen INTEGER CHECK (fullscreen IN (0,1)),
        created_at INTEGER NOT NULL,
        last_played_at INTEGER
      ) STRICT;
    `)
  }
}
