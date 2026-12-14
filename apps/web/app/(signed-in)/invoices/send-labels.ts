export type SendMethod = "email" | "peppol" | "manual";
export type SendStatus = "draft" | "finalised" | "sent";

export const sendMethodLabels: Record<SendMethod, string> = {
  email: "Sent by email",
  peppol: "Delivered over Peppol",
  manual: "Marked as sent by hand",
};

export const sendStatusLabels: Record<SendStatus, string> = {
  draft: "Draft",
  finalised: "Finalised",
  sent: "Sent",
};
