import { UserFacingError } from '../../app/errors'

export type MicrosoftAuthErrorKind =
  | 'network' // could not reach a service: retry later, credentials are not implicated
  | 'reauth' // the refresh token was rejected: the user must sign in again
  | 'denied' // the user declined on the Microsoft page
  | 'expired' // the device code expired before the user finished
  | 'config' // the application ID is wrong or not usable for this flow
  | 'not-approved' // Mojang has not approved this application ID for Minecraft services
  | 'blocked' // Xbox account state prevents sign-in (no profile, region, child account, ban...)
  | 'not-owned' // account does not own Minecraft: Java Edition
  | 'no-profile' // owns the game but has no Minecraft profile yet
  | 'service' // unexpected response from a service

/** Message is always safe and useful to show to the user; it never contains tokens. */
export class MicrosoftAuthError extends UserFacingError {
  constructor(
    message: string,
    readonly kind: MicrosoftAuthErrorKind
  ) {
    super(message)
    this.name = 'MicrosoftAuthError'
  }
}
