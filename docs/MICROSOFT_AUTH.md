# Microsoft sign-in

VeloxMC signs in with the OAuth **device code** flow: the launcher shows a short code, you enter it at
microsoft.com/link, and the launcher polls until you finish. The launcher never sees your password and
embeds no browser.

## Chain

1. `POST login.microsoftonline.com/consumers/oauth2/v2.0/devicecode` (scope `XboxLive.signin offline_access`), then poll `/token`.
2. Xbox Live user token (`user.auth.xboxlive.com`) -> XSTS token for `rp://api.minecraftservices.com/`.
3. `api.minecraftservices.com/authentication/login_with_xbox` -> Minecraft access token (about 24 h).
4. `entitlements/mcstore` must contain `game_minecraft` or `product_minecraft`; otherwise the account is refused.
5. `minecraft/profile` gives the UUID, name and active skin.

Ownership is re-checked on every token exchange. Documented XSTS errors (no Xbox profile, child account,
region, ban) are translated into plain messages.

## What you must do before it works

The launcher ships **no client ID**. You need your own:

1. Azure portal -> App registrations -> New registration. Supported account types: **Personal Microsoft accounts only**.
2. Authentication -> enable **Allow public client flows** (device code). No client secret is needed or used.
3. Request Mojang approval for the application ID at https://aka.ms/mce-reviewappid. Apps created after
   May 2023 are rejected by `login_with_xbox` (HTTP 403, "Invalid app registration") until approved.
   The launcher reports this case explicitly. Approval is manual and outside this project's control.
4. Paste the application (client) ID in Settings -> Microsoft sign-in.

Do not reuse another launcher's client ID.

## Storage

- Refresh token: SecretVault (OS-native encryption), key `ms:refresh:<minecraft uuid>`. Never in SQLite, logs or the renderer.
- Minecraft access token: memory only; refreshed 5 minutes before expiry; one refresh at a time per account.
- Microsoft rotates refresh tokens: the new one is stored before any further network step.
- A rejected refresh token (`invalid_grant` etc.) marks the account "Sign-in required" and keeps it; a network outage does not.
- Removing an account deletes its stored token.
- Network access is limited to HTTPS on `login.microsoftonline.com`, `user.auth.xboxlive.com`, `xsts.auth.xboxlive.com`, `api.minecraftservices.com`, `textures.minecraft.net`; redirects are refused.

## Verification status

Covered by automated tests against a mock server (`tests/microsoft-auth.test.ts`): wire format, error mapping,
rotation, single-flight refresh, cancellation, secrecy. **Not verified against the real services**: that needs
an approved client ID. Not implemented: signature verification of the entitlements JWT (relies on TLS).
