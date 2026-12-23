/** Error with an HTTP status, for messages that go to the user as they are. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
