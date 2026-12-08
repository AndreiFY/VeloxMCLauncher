/** An error whose message is safe and useful to show to the user. Everything else is reported generically over IPC. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UserFacingError'
  }
}
