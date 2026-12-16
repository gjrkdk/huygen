import Link from "next/link";
import { serverClient } from "@/lib/api";
import { InvitedSignUpForm } from "./invited-sign-up-form";

const unreadable = "The invitation could not be read. Try the link again later.";

async function problemOf(response: Response) {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown };
  return typeof body.error === "string" ? body.error : unreadable;
}

const roleText = { admin: "an admin", member: "a member" } as const;

export default async function InvitationPage({ params }: PageProps<"/invitations/[token]">) {
  const { token } = await params;
  const response = await (await serverClient()).v1.invitations[":token"].$get({ param: { token } });
  if (!response.ok) {
    const error = await problemOf(response);
    return (
      <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-6">
        <h1 className="text-2xl font-semibold tracking-tight">This invitation cannot be used</h1>
        <p role="alert" className="text-sm text-stone-600">
          {error}
        </p>
        <Link href="/sign-in" className="text-sm font-medium text-stone-900 underline">
          Sign in
        </Link>
      </main>
    );
  }
  const invitation = await response.json();

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Join {invitation.workspaceName ?? "the workspace"}</h1>
        <p className="text-sm text-stone-600">
          You are invited as {roleText[invitation.role]}. Create your account with the address the invitation was sent to.
        </p>
      </div>
      <InvitedSignUpForm token={token} email={invitation.email} />
    </main>
  );
}
