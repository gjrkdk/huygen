export class Forbidden extends Error {
  constructor(message = "Your role does not allow this.") {
    super(message);
  }
}
