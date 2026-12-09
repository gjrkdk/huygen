export class TaskInUse extends Error {
  constructor() {
    super("This task is used by time entries and cannot be deleted. Archive it instead.");
  }
}
