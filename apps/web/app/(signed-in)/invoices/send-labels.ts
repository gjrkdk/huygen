export type SendMethod = "email" | "peppol" | "manual";
export type InvoiceProgress = "draft" | "finalised" | "sent" | "paid" | "overdue";

export const sendMethodLabels: Record<SendMethod, string> = {
  email: "Sent by email",
  peppol: "Delivered over Peppol",
  manual: "Marked as sent by hand",
};

export const progressLabels: Record<InvoiceProgress, string> = {
  draft: "Draft",
  finalised: "Finalised",
  sent: "Sent",
  paid: "Paid",
  overdue: "Overdue",
};
