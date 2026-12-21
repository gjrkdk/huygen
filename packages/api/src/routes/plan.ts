import { createRoute, z } from "@hono/zod-openapi";
import { getReadOnlyState, getWorkspacePlan, openCustomerPortal, paidStatuses, startCheckout, type BillingPort, type Database, type Identity } from "@huygen/domain";
import { createRouter } from "../router";
import { LimitExcess, Problem, forbidden, invalidInput, json, unauthenticated } from "../schemas";

const notConfigured = "Billing is not set up on this server";

const interval = z.enum(["month", "year"]).openapi({ description: "Whether the workspace pays by month or by year", example: "year" });

const PlanSubscription = z
  .object({
    status: z.enum(paidStatuses).openapi({
      description: "trialing while the payments wait for the free access to end; past_due while Stripe retries a failed payment",
      example: "active",
    }),
    interval,
    quantity: z.int().openapi({ description: "The members the workspace pays for: its active members, owner included", example: 4 }),
    currentPeriodEnd: z.iso.datetime().openapi({ description: "When the next payment is due", example: "2027-12-19T15:00:00.000Z" }),
    cancelAt: z.iso.datetime().nullable().openapi({
      description: "When a subscription set to cancel ends, after which the workspace has the free plan; null while it renews",
      example: null,
    }),
    pricePerMember: z
      .object({
        amount: z.int().openapi({ description: "In the smallest unit of the currency, before tax", example: 9000 }),
        currency: z.string().openapi({ example: "EUR" }),
      })
      .nullable()
      .openapi({ description: "The price per member for each interval; null when Stripe gave none in the currency of the subscription" }),
  })
  .openapi("PlanSubscription");

const WorkspacePlan = z
  .object({
    plan: z.enum(["free", "paid"]).openapi({
      description: "paid while the workspace has free access or a subscription that is active, trialing or past due; free otherwise",
      example: "paid",
    }),
    freeAccessUntil: z.iso.datetime().openapi({
      description: "Until when the workspace has the paid plan without a subscription",
      example: "2027-01-18T14:30:00.000Z",
    }),
    daysOfFreeAccessLeft: z.int().openapi({ description: "Whole days of free access left, counted down as Stripe Checkout does, and at least 1 while it lasts; 0 once it ended", example: 29 }),
    subscription: PlanSubscription.nullable().openapi({
      description: "What the workspace pays, only for the owner and only while the subscription counts; null otherwise",
    }),
  })
  .openapi("WorkspacePlan");

const CheckoutChoice = z.object({ interval }).openapi("CheckoutChoice");

const Checkout = z
  .object({ url: z.url().openapi({ description: "The Stripe Checkout page to send the owner to", example: "https://checkout.stripe.com/c/pay/cs_test_a1" }) })
  .openapi("Checkout");

const Portal = z
  .object({ url: z.url().openapi({ description: "The Stripe customer portal to send the owner to", example: "https://billing.stripe.com/p/session/test_a1" }) })
  .openapi("Portal");

const show = createRoute({
  method: "get",
  path: "/v1/workspace/plan",
  summary: "Show the plan of the workspace",
  description: "For the owner and admins; only the owner sees what the workspace pays. Only on a server with billing set up, as the hosted version is.",
  responses: {
    200: { description: "The plan of the workspace", content: json(WorkspacePlan) },
    ...unauthenticated,
    ...forbidden,
    404: { description: notConfigured, content: json(Problem) },
  },
});

const ReadOnlyState = z
  .object({
    readOnly: z.boolean().openapi({
      description: "Whether every change is refused, because the workspace is on the free plan of a server with billing and above a limit of it",
      example: true,
    }),
    excesses: z.array(LimitExcess).openapi({ description: "Each limit of the free plan the workspace is above; empty when it is not read only" }),
    canUpgrade: z.boolean().openapi({ description: "Whether the session is the owner, who can upgrade or remove members" }),
  })
  .openapi("ReadOnlyState");

const showReadOnly = createRoute({
  method: "get",
  path: "/v1/workspace/read-only",
  summary: "Show whether the workspace is read only",
  description:
    "For every member. A workspace on the free plan that is above a limit of it can be read and exported, but every change is refused until the owner upgrades or brings it back within the limits. Without billing on the server it is never read only.",
  responses: {
    200: { description: "Whether the workspace is read only, and why", content: json(ReadOnlyState) },
    ...unauthenticated,
    ...forbidden,
  },
});

const checkout = createRoute({
  method: "post",
  path: "/v1/workspace/plan/checkout",
  summary: "Start paying for the paid plan",
  description:
    "Only for the owner. Starts a Stripe Checkout for the chosen interval, for every active member of the workspace, owner included, which returns to the plan page. While free access lasts more than two days, the first payment waits until it ends.",
  request: { body: { content: json(CheckoutChoice), required: true } },
  responses: {
    200: { description: "Where the owner pays", content: json(Checkout) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
    404: { description: notConfigured, content: json(Problem) },
    409: { description: "The workspace already pays for the plan", content: json(Problem) },
  },
});

const portal = createRoute({
  method: "post",
  path: "/v1/workspace/plan/portal",
  summary: "Manage the subscription",
  description:
    "Only for the owner, also one who took over the ownership. Opens the Stripe customer portal of the workspace to change the card, switch between monthly and yearly, see the invoices or cancel, which returns to the plan page.",
  responses: {
    200: { description: "Where the owner manages the subscription", content: json(Portal) },
    ...unauthenticated,
    ...forbidden,
    404: { description: notConfigured, content: json(Problem) },
    409: { description: "The workspace never paid, so it has no subscription to manage", content: json(Problem) },
  },
});

export function planRoutes(database: Database, identity: Identity, billing: BillingPort | null) {
  return createRouter()
    .openapi(show, async (c) => {
      const { freeAccessUntil, subscription, ...plan } = await getWorkspacePlan(database, c.get("actor"), { billing: billing !== null });
      return c.json(
        {
          ...plan,
          freeAccessUntil: freeAccessUntil.toISOString(),
          subscription: subscription && {
            ...subscription,
            currentPeriodEnd: subscription.currentPeriodEnd.toISOString(),
            cancelAt: subscription.cancelAt?.toISOString() ?? null,
          },
        },
        200,
      );
    })
    .openapi(portal, async (c) => {
      const returnUrl = new URL("/settings/plan", identity.appUrlOf(c.req.raw)).toString();
      return c.json(await openCustomerPortal(database, c.get("actor"), billing, { returnUrl }), 200);
    })
    .openapi(checkout, async (c) => {
      const planPage = new URL("/settings/plan", identity.appUrlOf(c.req.raw));
      const returnUrls = { successUrl: `${planPage}?checkout=completed`, cancelUrl: planPage.toString() };
      return c.json(await startCheckout(database, c.get("actor"), billing, { interval: c.req.valid("json").interval, ...returnUrls }), 200);
    })
    .openapi(showReadOnly, async (c) => c.json(await getReadOnlyState(database, c.get("actor")), 200));
}
