export class TimeEntryRunning extends Error {
  constructor() {
    super("This time entry is running. Stop the timer before you change it.");
  }
}
