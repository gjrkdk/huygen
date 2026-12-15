export class TimeEntryOnInvoice extends Error {
  constructor(message = "This time entry is on an invoice and can no longer be changed or deleted.") {
    super(message);
  }
}

export class TimeEntryInvoicedElsewhere extends TimeEntryOnInvoice {
  constructor({ tool, number }: { tool: string; number: string | null }) {
    super(`This time entry was invoiced in ${tool}${number === null ? "" : ` #${number}`} and can no longer be changed or deleted.`);
  }
}
