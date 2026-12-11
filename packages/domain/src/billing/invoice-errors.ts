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

export class InvoiceXmlNotFound extends Error {
  constructor() {
    super("This invoice has no e-invoice XML. Only invoices and credit notes finalised since e-invoices were introduced have one.");
  }
}

export class InvoiceLineNotFound extends Error {
  constructor() {
    super("The invoice has no such line.");
  }
}

export class LastInvoiceLine extends Error {
  constructor() {
    super("A draft keeps at least one line. Delete the draft instead.");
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

export class TimeEntryNotOnInvoice extends Error {
  constructor() {
    super("This time entry is not on the invoice.");
  }
}

export class ClientVatNumberMissing extends Error {
  constructor() {
    super("A reverse charge invoice needs the client's VAT number. Add it to the client, then finalise.");
  }
}
