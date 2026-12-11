import type { PeppolIdentifier } from "./peppol-identifier";

export interface PeppolSender {
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  vatNumber: string | null;
  companyRegistrationNumber: string | null;
  peppolIdentifier: PeppolIdentifier;
}

export type PeppolVerificationStatus = "pending" | "verified";

export interface PeppolVerification {
  status: PeppolVerificationStatus;
  verificationUrl: string | null;
}

export interface PeppolDocument {
  companyId: string;
  recipient: PeppolIdentifier;
  xml: Uint8Array;
}

export type PeppolDocumentStatus = { status: "sending" | "delivered" } | { status: "failed"; reason: string };

export interface PeppolTransport {
  registerSender(sender: PeppolSender): Promise<PeppolVerification & { companyId: string }>;
  readVerification(companyId: string): Promise<PeppolVerification>;
  lookUpParticipant(identifier: PeppolIdentifier): Promise<{ canReceive: boolean }>;
  sendDocument(document: PeppolDocument): Promise<{ documentId: string }>;
  readDocumentStatus(documentId: string): Promise<PeppolDocumentStatus>;
}
