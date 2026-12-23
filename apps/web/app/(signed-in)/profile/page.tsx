import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { signInProviderTexts } from "@/lib/sign-in-providers";
import { activityConnectionTexts, activityTexts } from "@/lib/activity";
import { cameBackFromActivityConnection } from "@/lib/activity-connection-texts";
import { calendarLinkTexts, calendarTexts } from "@/lib/calendar";
import { cameBackFromCalendar } from "@/lib/calendar-texts";
import { machineTexts } from "@/lib/machines";
import { isHosted } from "@/lib/hosted";
import { passwordResetIsAvailable } from "@/lib/password-reset";
import { LegalSection } from "@/lib/legal-links";
import { ConnectedAppsPanel } from "../settings/connected-apps-panel";
import { ActivityConnections } from "./activity-connections";
import { DeleteAccount } from "./delete-account";
import { LeaveWorkspace } from "./leave-workspace";
import { CalendarSection } from "./calendar-connection";
import { Machines } from "./machines";
import { NeverSuggestedPlaces } from "./never-suggested-places";
import { ProfileForm } from "./profile-form";
import { SignInMethods } from "./sign-in-methods";

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const { provider, error } = await searchParams;
  const client = await serverClient();
  const [response, sessionResponse, connectedApps, deletion, signInMethods, calendars, calendarLinks, activity, neverSuggested, machines] = await Promise.all([
    client.v1.profile.$get(),
    client.v1.session.$get(),
    client.v1["connected-apps"].$get(),
    client.v1.account.deletion.$get(),
    client.v1.profile["sign-in-methods"].$get(),
    client.v1.profile.calendars.$get(),
    client.v1.profile["calendar-links"].$get(),
    client.v1.profile["activity-connections"].$get(),
    client.v1.profile["never-suggested-places"].$get(),
    client.v1.profile.machines.$get(),
  ]);
  if (
    !response.ok ||
    !sessionResponse.ok ||
    !connectedApps.ok ||
    !deletion.ok ||
    !signInMethods.ok ||
    !calendars.ok ||
    !calendarLinks.ok ||
    !activity.ok ||
    !neverSuggested.ok ||
    !machines.ok
  ) {
    return redirectToSignIn();
  }
  const { connections } = await activity.json();
  const cameBackFromAConnection = cameBackFromCalendar(provider) || cameBackFromActivityConnection(provider);
  const { places } = await neverSuggested.json();
  const { methods, providers } = await signInMethods.json();
  const profile = await response.json();
  const { role } = await sessionResponse.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-stone-600">Signed in as {profile.email}. Your name is shown to your team.</p>
      </div>
      <ProfileForm name={profile.name} />
      <SignInMethods
        methods={methods}
        providers={providers}
        texts={await signInProviderTexts(cameBackFromAConnection ? {} : { provider, error })}
        passwordReset={await passwordResetIsAvailable()}
      />
      <CalendarSection
        {...await calendars.json()}
        texts={await calendarTexts({ provider, error })}
        {...await calendarLinks.json()}
        linkTexts={await calendarLinkTexts()}
      />
      {connections.length > 0 && <ActivityConnections connections={connections} texts={await activityConnectionTexts({ provider, error })} />}
      {places.length > 0 && <NeverSuggestedPlaces places={places} texts={await activityTexts()} />}
      <Machines {...await machines.json()} texts={await machineTexts()} />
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
