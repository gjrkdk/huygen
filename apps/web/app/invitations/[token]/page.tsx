import Link from "next/link";
import { serverClient } from "@/lib/api";
import { signInProvidersOn, signInProviderTexts } from "@/lib/sign-in-providers";
import { isHosted } from "@/lib/hosted";
import { LegalFooter } from "@/lib/legal-links";
import { SignOutButton } from "../../(signed-in)/sign-out-button";
import { AcceptInvitation } from "./accept-invitation";
import { InvitedSignInForm } from "./invited-sign-in-form";
import { InvitedSignUpForm } from "./invited-sign-up-form";

const unreadable = "The invitation could not be read. Try the link again later.";

async function problemOf(response: Response) {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown };
  return typeof body.error === "string" ? body.error : unreadable;
}

const roleText = { admin: "an admin", member: "a member" } as const;

export default async function InvitationPage({ params, searchParams }: PageProps<"/invitations/[token]">) {
  const { token } = await params;
  const { account, provider, error } = await searchParams;
  const hosted = isHosted();
  const client = await serverClient();
  const response = await client.v1.invitations[":token"].$get({ param: { token } });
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
  const signedIn = await client.v1.session.$get();
  const signedInAs = signedIn.ok ? (await signedIn.json()).user.email : undefined;
  const withAccount = account === "existing";
  const signedInAsAnother = signedInAs !== undefined && signedInAs.toLowerCase() !== invitation.email;

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Join {invitation.workspaceName ?? "the workspace"}</h1>
        <p className="text-sm text-stone-600">
          You are invited as {roleText[invitation.role]}.{" "}
          {signedInAsAnother
            ? `This invitation is for ${invitation.email}, but you are signed in as ${signedInAs}. Sign out to join with that address.`
            : signedInAs
            ? `You are signed in as ${signedInAs}; the workspace is added to your account.`
            : withAccount
              ? "Sign in with the address the invitation was sent to; the workspace is added to your account."
              : "Create your account with the address the invitation was sent to."}
        </p>
      </div>
      {signedInAsAnother ? (
        <SignOutButton then={`/invitations/${token}?account=existing`} />
      ) : signedInAs ? (
        <AcceptInvitation token={token} />
      ) : withAccount ? (
        <>
          <InvitedSignInForm token={token} email={invitation.email} />
          <p className="text-sm text-stone-600">
            New to Huygen?{" "}
            <Link href={`/invitations/${token}`} className="font-medium text-stone-900 underline">
              Create an account
            </Link>
          </p>
        </>
      ) : (
        <>
          <InvitedSignUpForm
            token={token}
            email={invitation.email}
            hosted={hosted}
            providers={await signInProvidersOn()}
            providerTexts={await signInProviderTexts({ provider, error })}
          />
          <p className="text-sm text-stone-600">
            Already have an account?{" "}
            <Link href={`/invitations/${token}?account=existing`} className="font-medium text-stone-900 underline">
              Sign in to join
            </Link>
          </p>
        </>
      )}
      {hosted && <LegalFooter />}
    </main>
  );
}
