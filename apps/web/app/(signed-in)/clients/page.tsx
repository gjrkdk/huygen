import { formatLanguage, formatTaxTreatment } from "@huygen/api/format";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { managesTheWorkspace } from "@/lib/role";
import { DeleteUnused } from "../delete-unused";
import { ClientForm } from "./client-form";
import { taxTreatmentSentence } from "./client-notices";
import { VatCheckPanel } from "./vat-check-panel";

export default async function ClientsPage() {
  const response = await (await serverClient()).v1.clients.$get();
  if (!response.ok) return redirectToSignIn();
  const { clients, viesChecksApply } = await response.json();
  const manages = await managesTheWorkspace();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-8 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
      {clients.length === 0 ? (
        <p className="text-sm text-stone-500">No clients yet.</p>
      ) : (
        <ul className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
          {clients.map((client) => (
            <li key={client.id} className="px-4 py-3 text-sm">
              {!("street" in client) ? (
                <span className="font-medium">{client.name}</span>
              ) : (
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-medium">{client.name}</span>
                    <span className="text-stone-600"> · {formatTaxTreatment(client.fixedTaxTreatment ?? client.suggestedTaxTreatment)} · {formatLanguage(client.language)} · {client.currency}</span>
                  </summary>
                  <div className="flex flex-col gap-6 pt-4">
                    <p className="text-stone-600">{taxTreatmentSentence(client)}</p>
                    <ClientForm client={client} />
                    <VatCheckPanel clientId={client.id} vatNumber={client.vatNumber} vatCheck={client.vatCheck} viesChecksApply={viesChecksApply} />
                    {manages && <DeleteUnused kind="client" id={client.id} />}
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {manages && <ClientForm />}
    </main>
  );
}
