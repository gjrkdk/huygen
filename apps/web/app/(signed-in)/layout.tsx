import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { isHosted } from "@/lib/hosted";
import { BetaNotice } from "@/lib/beta-notice";
import { browserLanguagesOf } from "@/lib/plan-limit-texts";
import { ReadOnlyNotice } from "@/lib/read-only-notice";
import { SignOutButton } from "./sign-out-button";
import { WorkspaceSwitcher } from "./workspace-switcher";

export default async function SignedInLayout({ children }: { children: ReactNode }) {
  const client = await serverClient();
  const response = await client.v1.session.$get();
  if (!response.ok) return redirectToSignIn();
  const { user, role } = await response.json();
  if (role === null) redirect("/no-workspace");
  const listed = await client.v1.workspaces.$get();
  const { workspaces } = listed.ok ? await listed.json() : { workspaces: [] };
  const isAdmin = role !== "member";
  const readOnlyResponse = await client.v1.workspace["read-only"].$get();
  const readOnly = readOnlyResponse.ok ? await readOnlyResponse.json() : null;

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-stone-200 px-6 py-3 text-sm">
        <nav className="flex items-center gap-6">
          <Link href="/" className="font-semibold tracking-tight">
            Huygen
          </Link>
          <Link href="/time" className="text-stone-600 hover:text-stone-900">
            Time
          </Link>
          <Link href="/clients" className="text-stone-600 hover:text-stone-900">
            Clients
          </Link>
          <Link href="/projects" className="text-stone-600 hover:text-stone-900">
            Projects
          </Link>
          <Link href="/tasks" className="text-stone-600 hover:text-stone-900">
            Tasks
          </Link>
          {isAdmin && (
            <Link href="/invoices" className="text-stone-600 hover:text-stone-900">
              Invoices
            </Link>
          )}
        </nav>
        <div className="flex items-center gap-4">
          <WorkspaceSwitcher workspaces={workspaces} />
          {isAdmin && (
            <Link href="/settings" className="text-stone-600 hover:text-stone-900">
              Settings
            </Link>
          )}
          <Link href="/profile" className="text-stone-600 hover:text-stone-900">
            Signed in as {user.email}
          </Link>
          <SignOutButton />
        </div>
      </header>
      {isHosted() && <BetaNotice />}
      {readOnly?.readOnly && (
        <ReadOnlyNotice state={readOnly} browserLanguages={browserLanguagesOf((await headers()).get("accept-language"))} showsPlan={isAdmin} />
      )}
      {children}
    </div>
  );
}
