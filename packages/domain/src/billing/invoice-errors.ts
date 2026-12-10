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

export class InvoiceFinalised extends Error {
  constructor() {
    super("This invoice is finalised and can no longer be changed or deleted.");
  }
}
