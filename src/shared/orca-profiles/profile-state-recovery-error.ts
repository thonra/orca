export class ProfileStateRecoveryCommandError extends Error {
  constructor(
    readonly code: 'invalid_argument' | 'runtime_error',
    message: string
  ) {
    super(message)
    this.name = 'ProfileStateRecoveryCommandError'
  }
}
