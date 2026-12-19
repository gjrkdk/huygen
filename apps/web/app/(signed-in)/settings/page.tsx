import Link from "next/link";
import { headers } from "next/headers";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { hasBilling } from "@/lib/billing";
import { isHosted } from "@/lib/hosted";
import { LegalSection } from "@/lib/legal-links";
import { LocalTodayRedirect } from "@/lib/local-today-redirect";
import { planTextsFor } from "@/lib/plan-texts";
import { Refusal, refusalOf } from "@/lib/refusal";
import { unnamedWorkspace } from "@/lib/workspace-name";
import { ConnectedAppsPanel } from "./connected-apps-panel";
import { DeleteWorkspace } from "./delete-workspace";
import { InvoiceNumberingForm } from "./invoice-numbering-form";
import { InvoiceRoundingForm } from "./invoice-rounding-form";
import { PeppolConnectionPanel } from "./peppol-connection-panel";
import { SettingsForm } from "./settings-form";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ today?: string }> }) {
  const { today } = await searchParams;
  if (!today) return <LocalTodayRedirect path="/settings" loadingMessage="Loading settings" />;
  const client = await serverClient();
  const [response, rounding, numbering, peppol, connectedApps, session] = await Promise.all([
    client.v1.workspace.settings.$get(),
    client.v1.workspace["invoice-rounding"].$get(),
    client.v1.workspace["invoice-numbering"].$get({ query: { today } }),
    client.v1.workspace["peppol-connection"].$get(),
    client.v1["connected-apps"].$get(),
    client.v1.session.$get(),
  ]);
  const refusal = await refusalOf(response);
  if (refusal) return <Refusal title="Settings" message={refusal} />;
  if (!response.ok || !rounding.ok || !numbering.ok || !peppol.ok || !connectedApps.ok || !session.ok) return redirectToSignIn();
  const peppolConnection = await peppol.json();
  const settings = await response.json();
  const { role } = await session.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-stone-600">These details appear on your invoices.</p>
      </div>
      <SettingsForm settings={settings} />
      <InvoiceNumberingForm numbering={await numbering.json()} />
      <InvoiceRoundingForm rounding={await rounding.json()} />
      {peppolConnection.available && <PeppolConnectionPanel connection={peppolConnection} />}
      {hasBilling() && <PlanSection acceptLanguage={(await headers()).get("accept-language")} />}
      <section aria-labelledby="team" className="flex flex-col gap-1 border-t border-stone-200 pt-6">
        <h2 id="team" className="text-lg font-semibold tracking-tight">
          Team
        </h2>
        <p className="text-sm text-stone-600">See who is in the workspace and invite colleagues.</p>
        <Link href="/settings/team" className="self-start text-sm font-medium underline">
          Manage the team
        </Link>
      </section>
      <ConnectedAppsPanel apps={(await connectedApps.json()).apps} />
      <section aria-labelledby="import" className="flex flex-col gap-1">
        <h2 id="import" className="text-lg font-semibold tracking-tight">
          Import
        </h2>
        <p className="text-sm text-stone-600">Switching from Harvest or another tool? Bring your clients, projects, tasks and time over.</p>
        <Link href="/settings/import" className="self-start text-sm font-medium underline">
          Import from Harvest or a CSV file
        </Link>
      </section>
      {isHosted() && (
        <LegalSection>
          <p className="text-sm text-stone-600">The terms, the privacy statement and the data processing agreement of the hosted Huygen.</p>
        </LegalSection>
      )}
      {role === "owner" && <DeleteWorkspace workspaceName={settings.companyName ?? unnamedWorkspace} />}
    </main>
  );
}

function PlanSection({ acceptLanguage }: { acceptLanguage: string | null }) {
  const texts = planTextsFor(acceptLanguage);
  return (
    <section aria-labelledby="plan" className="flex flex-col gap-1 border-t border-stone-200 pt-6">
      <h2 id="plan" className="text-lg font-semibold tracking-tight">
        {texts.title}
      </h2>
      <p className="text-sm text-stone-600">{texts.settingsDescription}</p>
      <Link href="/settings/plan" className="self-start text-sm font-medium underline">
        {texts.settingsLink}
      </Link>
    </section>
  );
}
