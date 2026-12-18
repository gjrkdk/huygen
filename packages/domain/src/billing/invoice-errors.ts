import type { Currency } from "../currency";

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

export class PeppolNotVerified extends Error {
  constructor() {
    super("Connect the workspace to Peppol and complete the provider's identity check before sending over Peppol.");
  }
}

export class ClientPeppolIdentifierMissing extends Error {
  constructor() {
    super("The client has no Peppol identifier. Add its VAT or enterprise number, or fix its Peppol identifier, then send.");
  }
}

export class InvoiceAlreadySentOverPeppol extends Error {
  constructor() {
    super("This invoice is on its way or delivered over Peppol. It can be sent again only after a failed attempt or when the client was not on Peppol.");
  }
}

export class EInvoiceNotForPeppol extends Error {
  constructor() {
    super("This invoice's e-invoice is an XRechnung, which Huygen does not send over Peppol. Download it and e-mail it to the client.");
  }
}

export class CreditedInvoiceNotForPeppol extends Error {
  constructor() {
    super("This invoice is credited, so it is not sent over Peppol. Send its credit note instead.");
  }
}

export class NoExchangeRate extends Error {
  constructor(readonly currencies: Currency[]) {
    super(
      "Huygen has no ECB reference rate for the invoice date to state the VAT in the national currency and could not get one from the ECB. Enter the rate by hand, or try again later.",
    );
  }
}

export class InvoiceNotSendable extends Error {
  constructor() {
    super("A draft cannot be marked as sent. Finalise it first.");
  }
}

export class DraftNotEmailable extends Error {
  constructor() {
    super("A draft cannot be emailed. Finalise it first.");
  }
}

export class EmailNotConfigured extends Error {
  constructor() {
    super("Email is not set up on this server.");
  }
}

export class InvoiceEmailNotSent extends Error {
  constructor(reason: string) {
    super(`The email could not be sent: ${reason}`);
  }
}

export class InvoiceNotPayable extends Error {
  constructor() {
    super("Only a finalised invoice can be paid; a draft or a credit note cannot.");
  }
}

export class DailyEmailLimitReached extends Error {
  constructor() {
    super("This workspace has reached its daily limit of invoice emails. Sending works again tomorrow.");
  }
}
