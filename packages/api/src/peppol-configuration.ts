import { fakePeppolTransport, type PeppolIdentifier, type PeppolTransport } from "@huygen/domain";

export interface PeppolEnvironment {
  PEPPOL_TRANSPORT?: string | undefined;
  PEPPOL_FAKE_PARTICIPANTS?: string | undefined;
  PEPPOL_FAKE_VERIFIED_AFTER_READS?: string | undefined;
}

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

function readsOf(reads: string | undefined) {
  if (!reads?.trim()) return undefined;
  const count = Number(reads);
  if (!Number.isInteger(count) || count < 1) throw new Error("PEPPOL_FAKE_VERIFIED_AFTER_READS needs a whole number from 1.");
  return count;
}

export function peppolTransportFrom(environment: PeppolEnvironment): PeppolTransport | null {
  const transport = environment.PEPPOL_TRANSPORT?.trim();
  if (!transport) return null;
  if (transport !== "fake") {
    throw new Error(`PEPPOL_TRANSPORT is "${transport}"; leave it out, or set it to "fake" for development and tests.`);
  }
  const verifiedAfterReads = readsOf(environment.PEPPOL_FAKE_VERIFIED_AFTER_READS);
  return fakePeppolTransport({
    participants: participantsOf(environment.PEPPOL_FAKE_PARTICIPANTS),
    ...(verifiedAfterReads === undefined ? {} : { verifiedAfterReads }),
  });
}
