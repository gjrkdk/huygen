export class TimeEntryNotResumable extends Error {
  constructor() {
    super("Only a stopped time entry of today can be resumed.");
  }
}
