import { randomUUID } from "node:crypto";
import type { PeppolIdentifier } from "./peppol-identifier";
import type { PeppolDocument, PeppolDocumentStatus, PeppolSender, PeppolTransport } from "./peppol-transport";

export interface FakePeppolOptions {
  participants?: PeppolIdentifier[];
  verifiedAfterReads?: number;
  deliveredAfterReads?: number;
}

function keyOf({ scheme, value }: PeppolIdentifier) {
  return `${scheme}:${value.toLowerCase()}`;
}

export function fakePeppolTransport({ participants = [], verifiedAfterReads, deliveredAfterReads }: FakePeppolOptions = {}) {
  const onPeppol = new Set(participants.map(keyOf));
  const senders: { companyId: string; company: PeppolSender }[] = [];
  const verified = new Set<string>();
  const verificationReads = new Map<string, number>();
  const documents = new Map<string, PeppolDocument & { status: PeppolDocumentStatus }>();
  const documentReads = new Map<string, number>();
  let failure: Error | null = null;
  let sendFailure: Error | null = null;

  function knownCompany(companyId: string) {
    if (!senders.some((sender) => sender.companyId === companyId)) throw new Error(`No Peppol company ${companyId}.`);
  }

  function knownDocument(documentId: string) {
    const document = documents.get(documentId);
    if (!document) throw new Error(`No Peppol document ${documentId}.`);
    return document;
  }

  function verificationOf(companyId: string) {
    return verified.has(companyId)
      ? { status: "verified" as const, verificationUrl: null }
      : { status: "pending" as const, verificationUrl: `https://peppol.example/verify/${companyId}` };
  }

  function unlessFailing() {
    if (failure) throw failure;
  }

  const transport: PeppolTransport = {
    async registerSender(company) {
      unlessFailing();
      const companyId = randomUUID();
      senders.push({ companyId, company });
      return { companyId, ...verificationOf(companyId) };
    },
    async readVerification(companyId) {
      unlessFailing();
      knownCompany(companyId);
      const count = (verificationReads.get(companyId) ?? 0) + 1;
      verificationReads.set(companyId, count);
      if (verifiedAfterReads !== undefined && count >= verifiedAfterReads) verified.add(companyId);
      return verificationOf(companyId);
    },
    async lookUpParticipant(identifier) {
      unlessFailing();
      return { canReceive: onPeppol.has(keyOf(identifier)) };
    },
    async sendDocument(document) {
      unlessFailing();
      if (sendFailure) throw sendFailure;
      knownCompany(document.companyId);
      const documentId = randomUUID();
      documents.set(documentId, { ...document, status: { status: "sending" } });
      return { documentId };
    },
    async readDocumentStatus(documentId) {
      unlessFailing();
      const document = knownDocument(documentId);
      const count = (documentReads.get(documentId) ?? 0) + 1;
      documentReads.set(documentId, count);
      if (deliveredAfterReads !== undefined && count >= deliveredAfterReads && document.status.status === "sending") {
        document.status = { status: "delivered" };
      }
      return document.status;
    },
  };

  return {
    ...transport,
    registeredSenders: () => senders.map((sender) => ({ ...sender })),
    sentDocuments: () => [...documents].map(([documentId, document]) => ({ documentId, ...document })),
    addParticipant: (identifier: PeppolIdentifier) => void onPeppol.add(keyOf(identifier)),
    verify: (companyId: string) => {
      knownCompany(companyId);
      verified.add(companyId);
    },
    settleDocument: (documentId: string, status: PeppolDocumentStatus) => {
      knownDocument(documentId).status = status;
    },
    failWith: (error: Error | null) => {
      failure = error;
    },
    refuseSendsWith: (error: Error | null) => {
      sendFailure = error;
    },
  };
}

export type FakePeppolTransport = ReturnType<typeof fakePeppolTransport>;
