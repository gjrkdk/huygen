import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { redirectToSignIn } from "@/lib/sign-in";
import { serverClient } from "@/lib/api";
import { planTextsFor } from "@/lib/plan-texts";
import { Refusal, refusalOf } from "@/lib/refusal";
import { CheckoutButtons } from "./checkout-buttons";

export default async function PlanPage() {
  const texts = planTextsFor((await headers()).get("accept-language"));
  const client = await serverClient();
  const response = await client.v1.workspace.plan.$get();
  if (response.status === 404) notFound();
  const refusal = await refusalOf(response);
  if (refusal) return <Refusal title={texts.title} message={refusal} />;
  if (!response.ok) return redirectToSignIn();
  const { plan, daysOfFreeAccessLeft, freeAccessUntil, subscription } = await response.json();
  const session = await client.v1.session.$get();
  const isOwner = session.ok && (await session.json()).role === "owner";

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
            <p className="text-sm text-stone-600">{texts.nextPayment({ currentPeriodEnd: new Date(subscription.currentPeriodEnd) })}</p>
          </>
        ) : (
          <p className="text-sm text-stone-600">{texts.freeAccess({ daysOfFreeAccessLeft, freeAccessUntil: new Date(freeAccessUntil) })}</p>
        )}
      </section>
      {isOwner && !subscription && <CheckoutButtons texts={{ choose: texts.choose, pay: texts.pay, checkoutFailed: texts.checkoutFailed }} />}
    </main>
  );
}
