const creditedInvoiceReason = "This invoice is credited, so it is not sent over Peppol. Send its credit note instead.";
const creditedAndSentReason = "This invoice is credited, so it cannot be sent again over Peppol. Send its credit note instead.";

export function peppolSectionsOf(isDraft: boolean, peppolAvailable: boolean, eInvoiceFormat: string | null) {
  const sending = !isDraft && peppolAvailable;
  return { recipient: sending && eInvoiceFormat !== "xrechnung-3", sending };
}

export function peppolBlockReason(credited: boolean, hasSendHistory: boolean, verified: boolean, eInvoice: { format: string } | null, clientIdentifier: unknown) {
  if (credited) return hasSendHistory ? creditedAndSentReason : creditedInvoiceReason;
  if (!eInvoice) return "This invoice has no e-invoice XML, so it cannot be sent over Peppol.";
  if (eInvoice.format !== "peppol-bis-3") return "An XRechnung is not sent over Peppol. Download it and e-mail it to the client.";
  if (!verified) return "Connect your workspace to Peppol in the settings and complete the identity check to send this invoice over Peppol.";
  if (!clientIdentifier) return "Fill in the client's Peppol identifier to send this invoice over Peppol.";
  return null;
}
