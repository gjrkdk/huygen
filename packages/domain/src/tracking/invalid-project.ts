export class InvalidProject extends Error {}

export class ProjectNotFound extends Error {
  constructor() {
    super("There is no such project.");
  }
}
