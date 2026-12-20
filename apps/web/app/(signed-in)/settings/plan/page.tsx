import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { showsFreeAccess } from "@/lib/plan";
import { planTextsFor } from "@/lib/plan-texts";
import { Refusal, refusalOf } from "@/lib/refusal";
import { PortalButton } from "@/lib/portal-button";
import { CheckoutButtons } from "./checkout-buttons";

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const texts = planTextsFor((await headers()).get("accept-language"));
  const client = await serverClient();
  const [sessionResponse, response] = await Promise.all([client.v1.session.$get(), client.v1.workspace.plan.$get()]);
  if (!sessionResponse.ok) return redirectToSignIn();
  const { role } = await sessionResponse.json();
  if (role === null) redirect("/no-workspace");
  if (response.status === 404) notFound();
  const refusal = await refusalOf(response);
  if (refusal) return <Refusal title={texts.title} message={refusal} />;
  if (!response.ok) return redirectToSignIn();
  const { plan, daysOfFreeAccessLeft, freeAccessUntil, subscription } = await response.json();
  const checkoutCompleted = (await searchParams).checkout === "completed";

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <Link href="/settings" className="text-sm text-stone-600 hover:text-stone-900">
          {texts.backToSettings}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{texts.title}</h1>
      </div>
      <section aria-label={texts.title} className="flex flex-col gap-1">
        <p className="text-lg font-semibold tracking-tight">{texts.planName[plan]}</p>
        {subscription ? (
          <>
            {subscription.pricePerMember && (
              <p className="text-sm text-stone-600">{texts.price({ interval: subscription.interval, pricePerMember: subscription.pricePerMember })}</p>
            )}
            <p className="text-sm text-stone-600">{texts.members(subscription)}</p>
            <p className="text-sm text-stone-600">
              {subscription.cancelAt
                ? texts.endsOn({ cancelAt: new Date(subscription.cancelAt) })
                : texts.nextPayment({ currentPeriodEnd: new Date(subscription.currentPeriodEnd) })}
            </p>
          </>
        ) : (
          showsFreeAccess({ plan, daysOfFreeAccessLeft }) && (
            <p className="text-sm text-stone-600">{texts.freeAccess({ daysOfFreeAccessLeft, freeAccessUntil: new Date(freeAccessUntil) })}</p>
          )
        )}
      </section>
      {subscription && <PortalButton texts={{ openPortal: texts.openPortal, portalFailed: texts.portalFailed }} />}
      {role === "owner" && !subscription && checkoutCompleted && <p role="status" className="text-sm text-stone-600">{texts.checkoutCompleted}</p>}
      {role === "owner" && !subscription && !checkoutCompleted && <CheckoutButtons texts={{ choose: texts.choose, pay: texts.pay, checkoutFailed: texts.checkoutFailed }} />}
    </main>
  );
}
