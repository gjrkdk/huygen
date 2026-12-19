import { redirect } from "next/navigation";
import { serverClient } from "@/lib/api";
import { startPath } from "@/lib/return-path";
import { redirectToSignIn } from "@/lib/sign-in";
import { DeleteAccount } from "../(signed-in)/profile/delete-account";
import { SignOutButton } from "../(signed-in)/sign-out-button";
import { NewWorkspaceForm } from "../(signed-in)/workspaces/new/new-workspace-form";

export default async function NoWorkspacePage() {
  const client = await serverClient();
  const [response, deletion] = await Promise.all([client.v1.session.$get(), client.v1.account.deletion.$get()]);
  if (!response.ok || !deletion.ok) return redirectToSignIn();
  const { user, workspaceId } = await response.json();
  if (workspaceId) redirect(startPath);

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">You are no longer in a workspace</h1>
        <p className="text-sm text-stone-600">
          You are signed in as {user.email}, but you are not a member of any workspace. Create a workspace of your own, or open the link
          in an invitation to join one.
        </p>
      </div>
      <NewWorkspaceForm />
      <div>
        <SignOutButton />
      </div>
      <DeleteAccount deletion={await deletion.json()} withInvoiceList={false} />
    </main>
  );
}
