import { fakePeppolTransport, type PeppolIdentifier, type PeppolTransport } from "@huygen/domain";
import { recommandTransport } from "./recommand";

export type PeppolEnvironment = Readonly<Record<string, string | undefined>>;

const participant = /^([0-9]{4}):(.+)$/;

function participantsOf(list: string | undefined): PeppolIdentifier[] {
  if (!list?.trim()) return [];
  return list.split(",").map((entry) => {
    const match = participant.exec(entry.trim());
    if (!match) {
      throw new Error("PEPPOL_FAKE_PARTICIPANTS needs identifiers as scheme:value separated by commas, such as 0208:0123456749.");
    }
    return { scheme: match[1]!, value: match[2]! };
  });
}

function readsOf(environment: PeppolEnvironment, name: "PEPPOL_FAKE_VERIFIED_AFTER_READS" | "PEPPOL_FAKE_DELIVERED_AFTER_READS") {
  const reads = environment[name];
  if (!reads?.trim()) return undefined;
  const count = Number(reads);
  if (!Number.isInteger(count) || count < 1) throw new Error(`${name} needs a whole number from 1.`);
  return count;
}

function recommandFrom(environment: PeppolEnvironment, fetchImplementation: typeof fetch) {
  const apiKey = environment.RECOMMAND_API_KEY?.trim();
  const apiSecret = environment.RECOMMAND_API_SECRET?.trim();
  if (!apiKey || !apiSecret) {
    throw new Error("PEPPOL_TRANSPORT is recommand, so RECOMMAND_API_KEY and RECOMMAND_API_SECRET need to be set.");
  }
  const baseUrl = environment.RECOMMAND_URL?.trim().replace(/\/+$/, "") || undefined;
  return recommandTransport({ apiKey, apiSecret, baseUrl, fetch: fetchImplementation });
}

export function peppolTransportFrom(environment: PeppolEnvironment, fetchImplementation: typeof fetch = fetch): PeppolTransport | null {
  const transport = environment.PEPPOL_TRANSPORT?.trim();
  if (!transport) return null;
  if (transport === "recommand") return recommandFrom(environment, fetchImplementation);
  if (transport !== "fake") {
    throw new Error(`PEPPOL_TRANSPORT is "${transport}"; leave it out, set it to "recommand", or to "fake" for development and tests.`);
  }
  const verifiedAfterReads = readsOf(environment, "PEPPOL_FAKE_VERIFIED_AFTER_READS");
  const deliveredAfterReads = readsOf(environment, "PEPPOL_FAKE_DELIVERED_AFTER_READS");
  return fakePeppolTransport({
    participants: participantsOf(environment.PEPPOL_FAKE_PARTICIPANTS),
    ...(verifiedAfterReads === undefined ? {} : { verifiedAfterReads }),
    ...(deliveredAfterReads === undefined ? {} : { deliveredAfterReads }),
  });
}
