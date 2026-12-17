import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDate, formatMoney, type Currency } from "@huygen/api/format";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { Refusal, refusalOf } from "@/lib/refusal";
import { DefaultRateForm } from "./default-rate-form";
import { InviteForm } from "./invite-form";
import { MemberActions } from "./member-actions";
import { OpenInvitations } from "./open-invitations";
import { roleText } from "./role-text";

export default async function TeamPage() {
  const client = await serverClient();
  const [sessionResponse, teamResponse, settingsResponse] = await Promise.all([
    client.v1.session.$get(),
    client.v1.team.$get(),
    client.v1.workspace.settings.$get(),
  ]);
  if (!sessionResponse.ok) return redirectToSignIn();
  const { role, user } = await sessionResponse.json();
  if (role === null) redirect("/no-workspace");
  const refusal = await refusalOf(teamResponse);
  if (refusal) return <Refusal title="Team" message={refusal} />;
  if (!teamResponse.ok || !settingsResponse.ok) return redirectToSignIn();
  const { defaultCurrency } = await settingsResponse.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <Link href="/settings" className="text-sm text-stone-600 hover:text-stone-900">
          Settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
      </div>
      <Team team={await teamResponse.json()} actorRole={role} actorUserId={user.id} currency={defaultCurrency} />
    </main>
  );
}

interface Rate {
  hourlyRate: { amount: number; currency: Currency };
  startsOn: string;
}

interface TeamProps {
  team: {
    members: { userId: string; name: string; displayName: string; email: string; role: keyof typeof roleText; rates: Rate[] }[];
    invitations: { id: string; email: string; role: "admin" | "member"; expiresAt: string }[];
  };
  actorRole: keyof typeof roleText;
  actorUserId: string;
  currency: Currency;
}

function Team({ team, actorRole, actorUserId, currency }: TeamProps) {
  return (
    <>
      <section aria-labelledby="members" className="flex flex-col gap-3">
        <h2 id="members" className="text-lg font-semibold tracking-tight">
          Members
        </h2>
        <ul className="flex flex-col divide-y divide-stone-200">
          {team.members.map((member) => (
            <li key={member.userId} aria-label={member.displayName} className="flex flex-col gap-2 py-3 text-sm">
              <div className="flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium text-stone-900">{member.displayName}</span>
                  {member.displayName !== member.email && <span className="text-stone-600">{member.email}</span>}
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-stone-600">{roleText[member.role]}</span>
                  <MemberActions member={member} actorRole={actorRole} actorUserId={actorUserId} />
                </div>
              </div>
              {member.rates.length === 0 ? (
                <p className="text-stone-600">No default rate</p>
              ) : (
                <ul aria-label={`Default rates of ${member.displayName}`} className="flex flex-col gap-0.5 text-stone-600">
                  {member.rates.map((rate) => (
                    <li key={rate.startsOn} className="tabular-nums">
                      {formatMoney(rate.hourlyRate)} per hour from {formatDate(rate.startsOn)}
                    </li>
                  ))}
                </ul>
              )}
              <DefaultRateForm key={JSON.stringify(member.rates)} member={{ userId: member.userId, name: member.displayName }} currency={currency} />
            </li>
          ))}
        </ul>
      </section>
      <OpenInvitations invitations={team.invitations} />
      <InviteForm invitesAdmins={actorRole === "owner"} />
    </>
  );
}
