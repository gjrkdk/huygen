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

export class InvoiceNotCreditable extends Error {
  constructor() {
    super("Only a finalised invoice can be credited; a draft or a credit note cannot.");
  }
}

export class InvoiceCredited extends Error {
  constructor() {
    super("This invoice is already credited.");
  }
}
