export class NoRunningTimer extends Error {
  constructor() {
    super("No timer is running.");
  }
}
