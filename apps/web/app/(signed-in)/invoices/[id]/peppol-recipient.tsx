import Link from "next/link";

export interface PeppolRecipient {
  status: "can_receive" | "not_on_peppol" | "no_identifier" | "unavailable";
  identifier: { scheme: string; value: string } | null;
}

export function PeppolRecipientNotice({ recipient, clientName }: { recipient: PeppolRecipient; clientName: string }) {
  const identifier = recipient.identifier && `${recipient.identifier.scheme}:${recipient.identifier.value}`;
  return (
    <p aria-label="Peppol" className="text-sm text-stone-600">
      {recipient.status === "can_receive" && `Client can receive on Peppol as ${identifier}.`}
      {recipient.status === "not_on_peppol" && `Client is not on Peppol: ${identifier} was not found. Send the PDF yourself.`}
      {recipient.status === "unavailable" && "Peppol could not be reached to check whether the client can receive. Reload to try again."}
      {recipient.status === "no_identifier" && (
        <>
          {clientName} has no Peppol identifier.{" "}
          <Link href="/clients" className="font-medium text-stone-900 underline">
            Fill in the client&apos;s Peppol identifier
          </Link>{" "}
          to check whether it can receive on Peppol.
        </>
      )}
    </p>
  );
}
