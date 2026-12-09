export class ClientNotFound extends Error {
  constructor() {
    super("There is no such client.");
  }
}
