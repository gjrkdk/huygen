import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { ProfileForm } from "./profile-form";

export default async function ProfilePage() {
  const response = await (await serverClient()).v1.profile.$get();
  if (!response.ok) return redirectToSignIn();
  const profile = await response.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-stone-600">Signed in as {profile.email}. Your name is shown to your team.</p>
      </div>
      <ProfileForm name={profile.name} />
    </main>
  );
}
