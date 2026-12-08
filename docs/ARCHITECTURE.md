# VeloxMC Launcher â€” Architecture

Electron + React + TypeScript (strict), built with electron-vite.

```
src/shared/    IPC contract (zod schemas), shared types. No electron/node imports.
src/main/      Main process: app lifecycle, security, IPC handlers, (later) services.
src/preload/   Typed bridge exposed as window.velox. One named method per channel.
src/renderer/  React UI. No fs/network access; talks to main only via window.velox.
tests/         Vitest unit tests.
```

## IPC rules
- All channels are declared in `src/shared/ipc.ts` with input and output zod schemas.
- `src/main/ipc/register.ts#handle` is the only way to register a channel. It verifies the sender
  frame URL, validates input, validates output, and maps errors to generic messages.
- The preload never exposes `ipcRenderer`, and never accepts a channel name from the renderer.

## Security baseline (implemented)
contextIsolation on, nodeIntegration off, sandbox on, webview blocked, navigation and window.open
blocked (https allowlist only), permissions denied, strict CSP via response headers
(dev adds only the Vite HMR origin), single-instance lock.

## Local infrastructure (Phase 2)

Data root is Electron `userData`. Layout (`src/main/persistence/layout.ts`):

```
veloxmc.db            SQLite (settings, instances). WAL mode, versioned migrations (PRAGMA user_version).
backups/              VACUUM INTO snapshots, taken before every migration; newest 10 kept.
secrets.json          OS-encrypted blobs (safeStorage). Never plaintext; never in SQLite.
shared/               immutable, shared: versions/ libraries/ assets/ runtimes/   (filled in Phase 3)
instances/<uuid>/     everything mutable for one instance; game dir = minecraft/
tmp/ logs/
```

- **Database**: `node:sqlite` (no native module). On open: integrity check; if corrupt the file is
  quarantined (`*.corrupt-<ts>`) and the newest good backup restored, else startup fails with a dialog.
  A database newer than the launcher is refused. Migrations are append-only and each runs in a transaction.
- **Settings**: one JSON row per section, validated by zod (`src/shared/settings.ts`). Defaults live in
  `DEFAULT_SETTINGS`, not `.default()` (Zod 4 applies defaults inside `.partial()`, which would make patches
  reset fields). Cross-field rules (min <= max memory) are checked on the merged result.
- **Secrets**: `SecretVault` over `safeStorage` async API. If no OS-backed encryption exists (e.g. Linux
  "basic_text"), writes fail rather than degrade. No IPC exposes it.
- **Downloads**: `DownloadManager` — queue with concurrency limit, HTTP Range resume, pause/cancel/retry,
  automatic retry of transient errors, SHA-1/256/512 verification, `.part` + atomic rename, dedupe by
  destination (a verified existing file is not re-downloaded), https-only host allowlist checked on *every*
  redirect hop, destinations confined to the data root.
- **Instances**: directory name is the UUID (renames never touch disk). Clone copies the game dir
  (symlinks preserved verbatim). Create/clone roll back DB and files on failure; delete removes files first.
  A `BusyCheck` hook will block delete/clone while the game runs (wired in Phase 3).
- **Composition root**: `src/main/services/index.ts`.

## Status
- Phase 1 foundation: done.
- Phase 2 local infrastructure: done and tested (see below), except the items under "Not yet".
- Home, Modpacks, Mods, Accounts, Servers, Screenshots are explicit "not implemented" states.
- PLAY stays disabled until the Minecraft engine (Phase 3).

### Not yet (Phase 2 follow-ups)
- "Minecraft directory" setting: moving the data root needs a bootstrap file read before the DB opens.
- Nothing enqueues downloads yet; the Downloads page is exercised by the unit tests only until Phase 3.
- Structured logs go to the console only; a rotating file sink is still to do.
- Instance icon, per-instance overrides (columns exist), export/import/repair.
- Linux/macOS untested.
