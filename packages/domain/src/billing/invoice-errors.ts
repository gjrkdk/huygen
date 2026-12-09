export class NothingToInvoice extends Error {
  constructor() {
    super("There is no uninvoiced time for this client in this period.");
  }
}

export class InvoiceNotFound extends Error {
  constructor() {
    super("There is no such invoice.");
  }
}

export class InvoiceLineNotFound extends Error {
  constructor() {
    super("The invoice has no such line.");
  }
}

export class InvoiceIsNotADraft extends Error {
  constructor() {
    super("Only a draft invoice can be changed.");
  }
}

export class LastInvoiceLine extends Error {
  constructor() {
    super("A draft keeps at least one line. Delete the draft instead.");
  }
}
