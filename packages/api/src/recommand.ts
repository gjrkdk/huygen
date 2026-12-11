import { createHmac, timingSafeEqual } from "node:crypto";
import type { PeppolIdentifier, PeppolTransport } from "@huygen/domain";

const officialBaseUrl = "https://app.recommand.eu";
const timeoutMilliseconds = 30_000;

export interface RecommandOptions {
  apiKey: string;
  apiSecret: string;
  baseUrl?: string | undefined;
  fetch?: typeof fetch;
}

interface RecommandAnswer {
  success?: boolean;
  errors?: Record<string, string[] | undefined>;
}

interface RecommandCompany {
  id: string;
  isVerified: boolean;
}

interface RecommandIdentifier {
  scheme: string;
  identifier: string;
}

interface RecommandDocument {
  deliveryStatus: "pending" | "delivered" | "failed" | null;
  deliveries: { failure: { category: string; message: string | null } | null }[];
}

export class RecommandRefused extends Error {
  constructor(request: string, status: number, reason: string) {
    super(`Recommand refused ${request} with status ${status}: ${reason}`);
  }
}

function reasonsOf({ errors }: RecommandAnswer) {
  const reasons = Object.values(errors ?? {}).flatMap((messages) => messages ?? []);
  return reasons.length > 0 ? reasons.join("; ") : "no reason given";
}

function addressOf({ scheme, value }: PeppolIdentifier) {
  return `${scheme}:${value}`;
}

const rootElement = /<(?:[A-Za-z_][\w.-]*:)?(Invoice|CreditNote)[\s>]/;
const customization = /<(?:[A-Za-z_][\w.-]*:)?CustomizationID>\s*([^<\s]+)\s*</;

function doctypeIdOf(xml: string) {
  const root = rootElement.exec(xml)?.[1];
  const customizationId = customization.exec(xml)?.[1];
  if (!root || !customizationId) throw new Error("The document is not a UBL invoice or credit note with a CustomizationID.");
  return `urn:oasis:names:specification:ubl:schema:xsd:${root}-2::${root}##${customizationId}::2.1`;
}

export function recommandTransport({ apiKey, apiSecret, baseUrl = officialBaseUrl, fetch: fetchImplementation = fetch }: RecommandOptions) {
  const authorization = `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString("base64")}`;

  async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const response = await fetchImplementation(`${baseUrl}/api/v1${path}`, {
      method,
      headers: { authorization, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMilliseconds),
    });
    const answer = (await response.json().catch(() => ({}))) as T & RecommandAnswer;
    if (!response.ok || answer.success === false) {
      throw new RecommandRefused(`${method} ${path}`, response.status, reasonsOf(answer));
    }
    return answer;
  }

  async function ensureIdentifier(companyId: string, { scheme, value }: PeppolIdentifier) {
    const { identifiers } = await call<{ identifiers: RecommandIdentifier[] }>("GET", `/companies/${encodeURIComponent(companyId)}/identifiers`);
    const known = identifiers.some(
      (identifier) => identifier.scheme === scheme && identifier.identifier.toLowerCase() === value.toLowerCase(),
    );
    if (!known) await call("POST", `/companies/${encodeURIComponent(companyId)}/identifiers`, { scheme, identifier: value });
  }

  const transport: PeppolTransport = {
    async registerSender(sender) {
      const { company, verificationUrl } = await call<{ company: RecommandCompany; verificationUrl: string }>("POST", "/companies", {
        name: sender.name,
        address: sender.street,
        postalCode: sender.postalCode,
        city: sender.city,
        country: sender.country,
        vatNumber: sender.vatNumber,
        enterpriseNumber: sender.companyRegistrationNumber,
        isSmpRecipient: false,
      });
      await ensureIdentifier(company.id, sender.peppolIdentifier);
      return company.isVerified
        ? { companyId: company.id, status: "verified", verificationUrl: null }
        : { companyId: company.id, status: "pending", verificationUrl };
    },
    async readVerification(companyId) {
      const { company } = await call<{ company: RecommandCompany }>("GET", `/companies/${encodeURIComponent(companyId)}`);
      if (company.isVerified) return { status: "verified", verificationUrl: null };
      const { verificationUrl } = await call<{ verificationUrl: string }>("POST", `/companies/${encodeURIComponent(companyId)}/verify`);
      return { status: "pending", verificationUrl };
    },
    async lookUpParticipant(identifier) {
      const { isValid } = await call<{ isValid: boolean }>("POST", "/verify", { peppolAddress: addressOf(identifier) });
      return { canReceive: isValid };
    },
    async sendDocument({ companyId, recipient, xml }) {
      const document = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(xml);
      const doctypeId = doctypeIdOf(document);
      const { id } = await call<{ id: string }>("POST", `/${encodeURIComponent(companyId)}/send`, {
        recipient: addressOf(recipient),
        documentType: "xml",
        doctypeId,
        document,
      });
      return { documentId: id };
    },
    async readDocumentStatus(documentId) {
      const { document } = await call<{ document: RecommandDocument }>("GET", `/documents/${encodeURIComponent(documentId)}`);
      if (document.deliveryStatus === "delivered") return { status: "delivered" };
      if (document.deliveryStatus !== "failed") return { status: "sending" };
      const reasons = document.deliveries.flatMap(({ failure }) => (failure ? [failure.message ?? failure.category] : []));
      return { status: "failed", reason: reasons.length > 0 ? reasons.join("; ") : "Recommand gave no reason." };
    },
  };
  return transport;
}

export function recommandSignatureIsValid(secret: string, rawBody: Uint8Array, signature: string | undefined) {
  if (!signature) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const received = Buffer.from(signature);
  return received.length === expected.length && timingSafeEqual(received, expected);
}
