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
