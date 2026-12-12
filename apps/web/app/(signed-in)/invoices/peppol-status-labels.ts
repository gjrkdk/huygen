export type PeppolSendStatus = "not_on_peppol" | "sending" | "delivered" | "failed";

export const peppolStatusLabels: Record<PeppolSendStatus, string> = {
  not_on_peppol: "Not on Peppol",
  sending: "Sending",
  delivered: "Delivered",
  failed: "Failed",
};
