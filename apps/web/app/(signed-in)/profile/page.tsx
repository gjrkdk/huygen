import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { isHosted } from "@/lib/hosted";
import { LegalSection } from "@/lib/legal-links";
import { ConnectedAppsPanel } from "../settings/connected-apps-panel";
import { DeleteAccount } from "./delete-account";
import { LeaveWorkspace } from "./leave-workspace";
import { ProfileForm } from "./profile-form";

export default async function ProfilePage() {
  const client = await serverClient();
  const [response, sessionResponse, connectedApps, deletion] = await Promise.all([
    client.v1.profile.$get(),
    client.v1.session.$get(),
    client.v1["connected-apps"].$get(),
    client.v1.account.deletion.$get(),
  ]);
  if (!response.ok || !sessionResponse.ok || !connectedApps.ok || !deletion.ok) return redirectToSignIn();
  const profile = await response.json();
  const { role } = await sessionResponse.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-stone-600">Signed in as {profile.email}. Your name is shown to your team.</p>
      </div>
      <ProfileForm name={profile.name} />
      {role === "member" && <ConnectedAppsPanel apps={(await connectedApps.json()).apps} />}
      {role !== "owner" && <LeaveWorkspace />}
      <DeleteAccount deletion={await deletion.json()} withInvoiceList />
      {isHosted() && (
        <LegalSection>
          {profile.agreedToTermsAt && (
            <p className="text-sm text-stone-600">
              You agreed to the terms and the privacy statement on{" "}
              {new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(profile.agreedToTermsAt))}.
            </p>
          )}
        </LegalSection>
      )}
    </main>
  );
}
