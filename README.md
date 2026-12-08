# VeloxMC Launcher

An open-source Minecraft: Java Edition launcher built with Electron, React and TypeScript.
It installs and launches Minecraft versions, manages instances and accounts, and signs in
with Microsoft using the OAuth device-code flow.

VeloxMC Launcher is not affiliated with Mojang Studios or Microsoft. Minecraft is a trademark of Mojang Studios.

## Status

Work in progress. Implemented and tested:

- Instances (create, clone, rename, delete, repair), vanilla versions from Mojang's manifest
- Download manager with resume, hash verification and a host allowlist
- Mojang-managed Java runtimes (or a detected system Java)
- Launching with a live console
- Offline profiles (local names only, not Minecraft accounts)
- Microsoft sign-in (Xbox Live, XSTS, Minecraft services, ownership check, profile, skin, token refresh)

Not yet implemented: mod loaders (Forge, Fabric, NeoForge, Quilt), Modrinth/CurseForge, servers, screenshots,
auto-update and installers. Only tested on Windows 11.

Microsoft sign-in is tested against a mock server. Using it for real requires your own Azure application ID
approved by Mojang; see [docs/MICROSOFT_AUTH.md](docs/MICROSOFT_AUTH.md).

## Security

- Sandboxed renderer with context isolation; a single typed, validated IPC contract
- Strict Content-Security-Policy, blocked navigation and popups, allowlisted external links
- Microsoft refresh tokens are stored only through the OS-native encryption (Electron `safeStorage`),
  never in SQLite, logs or the UI. Minecraft access tokens stay in memory.
- No client secret and no hardcoded identifiers; network access for sign-in is limited to the Microsoft, Xbox and Minecraft hosts

## Development

    npm install
    node node_modules/electron/install.js   # if the Electron binary is missing
    npm run dev          # run the app
    npm run typecheck
    npm test
    npm run build

Architecture and decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DECISIONS.md](docs/DECISIONS.md).

## License

[MIT](LICENSE)
