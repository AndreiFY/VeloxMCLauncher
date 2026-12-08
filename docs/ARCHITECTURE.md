# VeloxMC Launcher — Architecture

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

## Minecraft engine (Phase 3)

- **Library choice**: `@xmcl/core` **2.15.1**, pinned exactly. It parses version JSON (inheritance, platform
  rules), builds launch arguments, extracts natives and links legacy assets. 2.16.x depends on
  `@xmcl/unzip@2.2.0`, which was published with an uninstallable `workspace:^*` dependency. Re-evaluate later.
  Downloading is NOT delegated to it: all files go through our `DownloadManager` (allowlist, hashes, resume).
- **Manifest** (`minecraft/manifest.ts`): Mojang `version_manifest_v2`, schema-validated, cached in memory (10 min)
  and on disk; falls back to the cache (flagged `stale`) when offline.
- **Installer** (`minecraft/installer.ts`): one *job* per version: version JSON (sha1 from manifest) -> client jar,
  libraries, asset index, logging config, then asset objects. Everything is sha1-verified and confined to the
  shared directories. `.velox-installed` marker + `isInstalled()` (existence and size) is the cheap launch-time
  check; running `install()` again is a full hash-verifying repair.
- **Jobs** (`jobs/job-registry.ts`): a job shows as one row with aggregate bytes/files/speed/ETA; its thousands of
  files are hidden `DownloadManager` tasks. Fail-fast on first error, cancel and retry supported, duplicate
  requests join the running job.
- **Java** (`java/`): preference order is user-configured path (must satisfy the version) -> Mojang managed runtime
  for the exact component the version asks for (official per-file manifests; no archive extraction) -> suitable
  system Java. Java <= 8-era versions only accept Java 8. Detection only ever executes a binary named `java`.
  Mojang ships no runtime for Linux arm64; there the system Java path is the only option.
- **Launch** (`launch/`): `LaunchService.play()` validates synchronously and prepares in the background;
  `GameProcessManager` owns the process, a bounded console (5000 lines) and graceful-then-forced stop.
  Natives are extracted per instance (`instances/<uuid>/natives`); libraries/assets are shared.
- **Accounts**: only *offline* profiles exist so far (needed to launch). They are labelled as such everywhere and
  use a locally derived UUID. Microsoft accounts are Phase 4.
- **Loaders**: not implemented. Creating or launching a non-vanilla instance is refused with an explicit message.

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
