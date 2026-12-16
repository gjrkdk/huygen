import Link from "next/link";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { Refusal, refusalOf } from "@/lib/refusal";
import { InviteForm } from "./invite-form";
import { OpenInvitations } from "./open-invitations";
import { roleText } from "./role-text";

export default async function TeamPage() {
  const client = await serverClient();
  const [sessionResponse, teamResponse] = await Promise.all([client.v1.session.$get(), client.v1.team.$get()]);
  if (!sessionResponse.ok) return redirectToSignIn();
  const { role } = await sessionResponse.json();
  const refusal = await refusalOf(teamResponse);
  if (refusal) return <Refusal title="Team" message={refusal} />;
  if (!teamResponse.ok) return redirectToSignIn();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <Link href="/settings" className="text-sm text-stone-600 hover:text-stone-900">
          Settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
      </div>
      <Team team={await teamResponse.json()} invitesAdmins={role === "owner"} />
    </main>
  );
}

interface TeamProps {
  team: {
    members: { userId: string; name: string; displayName: string; email: string; role: keyof typeof roleText }[];
    invitations: { id: string; email: string; role: "admin" | "member"; expiresAt: string }[];
  };
  invitesAdmins: boolean;
}

function Team({ team, invitesAdmins }: TeamProps) {
  return (
    <>
      <section aria-labelledby="members" className="flex flex-col gap-3">
        <h2 id="members" className="text-lg font-semibold tracking-tight">
          Members
        </h2>
        <ul className="flex flex-col divide-y divide-stone-200">
          {team.members.map((member) => (
            <li key={member.userId} aria-label={member.displayName} className="flex items-center justify-between gap-4 py-3 text-sm">
              <div className="flex flex-col gap-0.5">
                <span className="font-medium text-stone-900">{member.displayName}</span>
                {member.name && <span className="text-stone-600">{member.email}</span>}
              </div>
              <span className="text-stone-600">{roleText[member.role]}</span>
            </li>
          ))}
        </ul>
      </section>
      <OpenInvitations invitations={team.invitations} />
      <InviteForm invitesAdmins={invitesAdmins} />
    </>
  );
}
