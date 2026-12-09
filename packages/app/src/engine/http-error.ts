/** An error from the ClariPrompt service, already phrased for the customer. */
export class ServiceError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}
