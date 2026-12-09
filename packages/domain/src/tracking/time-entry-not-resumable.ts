export class TimeEntryNotResumable extends Error {
  constructor() {
    super("Only a stopped time entry of today with less than 24 hours can be resumed.");
  }
}
