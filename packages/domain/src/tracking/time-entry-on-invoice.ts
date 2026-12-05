export class TimeEntryOnInvoice extends Error {
  constructor() {
    super("This time entry is on an invoice and can no longer be changed or deleted.");
  }
}
