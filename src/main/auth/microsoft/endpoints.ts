/** Hosts the sign-in flow may talk to. Deliberately separate from (and narrower than) the download allowlist. */
export const AUTH_HOSTS: readonly string[] = [
  'login.microsoftonline.com',
  'user.auth.xboxlive.com',
  'xsts.auth.xboxlive.com',
  'api.minecraftservices.com',
  'textures.minecraft.net'
]

/** Consumer Microsoft accounts only: Minecraft rejects Entra tenant ids and "common". */
export const TENANT = 'consumers'
export const MS_SCOPE = 'XboxLive.signin offline_access'

export interface MsEndpoints {
  deviceCode: string
  token: string
  xboxUser: string
  xsts: string
  minecraftLogin: string
  entitlements: string
  profile: string
}

export const MS_ENDPOINTS: MsEndpoints = {
  deviceCode: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/devicecode`,
  token: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`,
  xboxUser: 'https://user.auth.xboxlive.com/user/authenticate',
  xsts: 'https://xsts.auth.xboxlive.com/xsts/authorize',
  minecraftLogin: 'https://api.minecraftservices.com/authentication/login_with_xbox',
  entitlements: 'https://api.minecraftservices.com/entitlements/mcstore',
  profile: 'https://api.minecraftservices.com/minecraft/profile'
}
