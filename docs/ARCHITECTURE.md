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

## Status
Phase 1 (foundation) only. Pages other than Home and Settings are explicit "not implemented"
states. The PLAY button is disabled until the engine exists. Accent color is kept in localStorage
until the SQLite settings store lands in Phase 2.
