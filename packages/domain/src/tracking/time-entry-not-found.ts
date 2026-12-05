export class TimeEntryNotFound extends Error {
  constructor() {
    super("There is no such time entry.");
  }
}
