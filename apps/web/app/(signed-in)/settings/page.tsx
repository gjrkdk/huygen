import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { SettingsForm } from "./settings-form";

export default async function SettingsPage() {
  const response = await (await serverClient()).v1.workspace.settings.$get();
  if (!response.ok) return redirectToSignIn();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-stone-600">These details appear on your invoices.</p>
      </div>
      <SettingsForm settings={await response.json()} />
    </main>
  );
}
