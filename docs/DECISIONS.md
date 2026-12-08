# Decisions
1. electron-vite for one config across main/preload/renderer.
2. `@xmcl/core` + `@xmcl/installer` planned for the Minecraft engine, wrapped behind our own interface.
3. Own download manager (undici) for unified queue, hashing and resume.
4. `node:sqlite` (built into Electron 45 / Node 24, verified working, SQLite 3.54) instead of `better-sqlite3`: no native module to rebuild per platform. Risk: the Node API is still flagged experimental upstream, so all access goes through `persistence/database.ts`. Tokens use Electron `safeStorage`, never SQLite.
5. CurseForge key is user-supplied in Settings; the integration is disabled without it.
6. Microsoft auth needs our own Azure client ID; whether XboxLive.signin needs approval is unverified.
7. HashRouter in the renderer because the packaged app loads from file://.
