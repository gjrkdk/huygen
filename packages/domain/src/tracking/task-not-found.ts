export class TaskNotFound extends Error {
  constructor() {
    super("There is no such task.");
  }
}
