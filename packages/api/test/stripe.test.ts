import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { stripeBilling, stripeBillingFrom, stripeSignatureIsValid, subscriptionFromStripe } from "../src/stripe";
import recordedSubscription from "./stripe/subscription.json";

const configuration = { secretKey: "sk_test_123", webhookSecret: "whsec_123", priceMonthly: "price_monthly", priceYearly: "price_yearly" };

function signed(secret: string, body: string, timestamp: number) {
  return `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

describe("subscriptionFromStripe", () => {
  it("reads the subscription, with the price per member in the currency the customer pays in", () => {
    expect(subscriptionFromStripe(recordedSubscription)).toEqual({
      id: "sub_1QhuygenYearly4Members",
      customerId: "cus_RhuygenGentStudio",
      workspaceId: "5b1d2a4e-8f3c-4d6a-9b7e-1c2d3e4f5a6b",
      status: "active",
      interval: "year",
      quantity: 4,
      currentPeriodEnd: new Date("2027-12-19T15:00:00.000Z"),
      cancelAt: null,
      pricePerMember: { amount: 9000, currency: "EUR" },
    });
  });

  it("reads when a subscription set to cancel ends: at cancel_at, or at the end of the period when only cancel_at_period_end is set", () => {
    expect(subscriptionFromStripe({ ...recordedSubscription, cancel_at: 1813417200 }).cancelAt).toEqual(new Date("2027-06-19T15:00:00.000Z"));
    expect(subscriptionFromStripe({ ...recordedSubscription, cancel_at_period_end: true }).cancelAt).toEqual(new Date("2027-12-19T15:00:00.000Z"));
  });

  it("has no workspace without one in the metadata, and no price without one in the currency of the subscription", () => {
    const elsewhere = {
      ...recordedSubscription,
      currency: "gbp",
      metadata: { workspace_id: "not a workspace" },
    };

    expect(subscriptionFromStripe(elsewhere)).toMatchObject({ workspaceId: null, pricePerMember: null });
  });
});

describe("stripeBilling", () => {
  it("starts a subscription Checkout Session with Managed Payments for the chosen price and quantity", async () => {
    const requests: Request[] = [];
    const billing = stripeBilling(configuration, {
      fetch: async (input, init) => {
        requests.push(new Request(input, init));
        return Response.json({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
      },
    });

    const checkout = await billing.startCheckout({
      workspaceId: "5b1d2a4e-8f3c-4d6a-9b7e-1c2d3e4f5a6b",
      interval: "year",
      quantity: 3,
      customerEmail: "ada@gentstudio.example",
      customerId: null,
      trialEnd: new Date("2027-01-18T12:00:00Z"),
      successUrl: "https://huygen.example/settings/plan?checkout=completed",
      cancelUrl: "https://huygen.example/settings/plan",
    });

    expect(checkout).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    const [request] = requests;
    expect(request!.method).toBe("POST");
    expect(request!.url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(request!.headers.get("authorization")).toBe("Bearer sk_test_123");
    expect(Object.fromEntries(new URLSearchParams(await request!.text()))).toEqual({
      mode: "subscription",
      "managed_payments[enabled]": "true",
      "line_items[0][price]": "price_yearly",
      "line_items[0][quantity]": "3",
      client_reference_id: "5b1d2a4e-8f3c-4d6a-9b7e-1c2d3e4f5a6b",
      "subscription_data[metadata][workspace_id]": "5b1d2a4e-8f3c-4d6a-9b7e-1c2d3e4f5a6b",
      "subscription_data[trial_end]": "1800273600",
      success_url: "https://huygen.example/settings/plan?checkout=completed",
      cancel_url: "https://huygen.example/settings/plan",
      customer_email: "ada@gentstudio.example",
    });
  });

  it("opens a customer portal session for the customer that returns to the plan page", async () => {
    const requests: Request[] = [];
    const billing = stripeBilling(configuration, {
      fetch: async (input, init) => {
        requests.push(new Request(input, init));
        return Response.json({ id: "bps_1", url: "https://billing.stripe.com/p/session/test_1" });
      },
    });

    const portal = await billing.openPortal({ customerId: "cus_RhuygenGentStudio", returnUrl: "https://huygen.example/settings/plan" });

    expect(portal).toEqual({ url: "https://billing.stripe.com/p/session/test_1" });
    const [request] = requests;
    expect(request!.method).toBe("POST");
    expect(request!.url).toBe("https://api.stripe.com/v1/billing_portal/sessions");
    expect(request!.headers.get("authorization")).toBe("Bearer sk_test_123");
    expect(Object.fromEntries(new URLSearchParams(await request!.text()))).toEqual({
      customer: "cus_RhuygenGentStudio",
      return_url: "https://huygen.example/settings/plan",
    });
  });

  it("reads a subscription with the prices in every currency", async () => {
    const urls: string[] = [];
    const billing = stripeBilling(configuration, {
      fetch: async (input) => {
        urls.push(String(input));
        return Response.json(recordedSubscription);
      },
    });

    expect((await billing.readSubscription("sub_1QhuygenYearly4Members")).pricePerMember).toEqual({ amount: 9000, currency: "EUR" });
    expect(urls).toEqual(["https://api.stripe.com/v1/subscriptions/sub_1QhuygenYearly4Members?expand[]=items.data.price.currency_options"]);
  });

  it("changes the quantity of the subscription item with prorations on the next invoice", async () => {
    const requests: Request[] = [];
    const billing = stripeBilling(configuration, {
      fetch: async (input, init) => {
        requests.push(new Request(input, init));
        return Response.json(recordedSubscription);
      },
    });

    await billing.changeQuantity("sub_1QhuygenYearly4Members", 5);

    const update = requests.at(-1)!;
    expect(update.method).toBe("POST");
    expect(update.url).toBe("https://api.stripe.com/v1/subscription_items/si_RhuygenYearly");
    expect(Object.fromEntries(new URLSearchParams(await update.text()))).toEqual({ quantity: "5", proration_behavior: "create_prorations" });
  });

  it("refuses to change the quantity of a subscription with more than one item", async () => {
    const methods: string[] = [];
    const [item] = recordedSubscription.items.data;
    const twoItems = { ...recordedSubscription, items: { ...recordedSubscription.items, data: [item, { ...item, id: "si_Second" }] } };
    const billing = stripeBilling(configuration, {
      fetch: async (input, init) => {
        methods.push(new Request(input, init).method);
        return Response.json(twoItems);
      },
    });

    await expect(billing.changeQuantity("sub_1QhuygenYearly4Members", 5)).rejects.toThrow();
    expect(methods).toEqual(["GET"]);
  });

  it("cancels a subscription immediately, without prorating", async () => {
    const requests: Request[] = [];
    const billing = stripeBilling(configuration, {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        requests.push(request);
        return Response.json({ ...recordedSubscription, status: request.method === "DELETE" ? "canceled" : "active" });
      },
    });

    await billing.cancelSubscription("sub_1QhuygenYearly4Members");

    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "GET https://api.stripe.com/v1/subscriptions/sub_1QhuygenYearly4Members",
      "DELETE https://api.stripe.com/v1/subscriptions/sub_1QhuygenYearly4Members",
    ]);
  });

  it("leaves a subscription that Stripe already ended", async () => {
    const methods: string[] = [];
    const billing = stripeBilling(configuration, {
      fetch: async (input, init) => {
        methods.push(new Request(input, init).method);
        return Response.json({ ...recordedSubscription, status: "canceled" });
      },
    });

    await billing.cancelSubscription("sub_1QhuygenYearly4Members");

    expect(methods).toEqual(["GET"]);
  });

  it("says why Stripe refused", async () => {
    const billing = stripeBilling(configuration, {
      fetch: async () => Response.json({ error: { message: "No such subscription: 'sub_x'" } }, { status: 404 }),
    });

    await expect(billing.readSubscription("sub_x")).rejects.toThrow("No such subscription: 'sub_x'");
  });
});

describe("stripeBillingFrom", () => {
  const environment = {
    STRIPE_SECRET_KEY: "sk_test_123",
    STRIPE_WEBHOOK_SECRET: "whsec_123",
    STRIPE_PRICE_MONTHLY: "price_monthly",
    STRIPE_PRICE_YEARLY: "price_yearly",
  };

  async function portalUrlCalledWith(variables: Record<string, string>) {
    const urls: string[] = [];
    const billing = stripeBillingFrom(variables, async (input) => {
      urls.push(String(input));
      return Response.json({ url: "https://billing.stripe.com/p/session/test_1" });
    });
    await billing!.openPortal({ customerId: "cus_1", returnUrl: "https://huygen.example/settings/plan" });
    return urls[0];
  }

  it("talks to Stripe, or to the address in STRIPE_URL such as a fake", async () => {
    expect(await portalUrlCalledWith(environment)).toBe("https://api.stripe.com/v1/billing_portal/sessions");
    expect(await portalUrlCalledWith({ ...environment, STRIPE_URL: " http://localhost:3198/stripe " })).toBe("http://localhost:3198/stripe/v1/billing_portal/sessions");
  });

  it("is absent without billing configured", () => {
    expect(stripeBillingFrom({ STRIPE_URL: "http://localhost:3198/stripe" })).toBeNull();
  });
});

describe("stripeSignatureIsValid", () => {
  const body = '{"id":"evt_1"}';
  const now = new Date("2026-12-19T12:00:00Z");
  const timestamp = now.getTime() / 1000;

  it("accepts a signature of the body with the secret, among others", () => {
    const header = `${signed("whsec_123", body, timestamp)},v1=${"0".repeat(64)},v0=abc`;

    expect(stripeSignatureIsValid("whsec_123", new TextEncoder().encode(body), header, now)).toBe(true);
  });

  it("refuses another secret, another body, an old timestamp or no header", () => {
    const encoded = new TextEncoder().encode(body);

    expect(stripeSignatureIsValid("whsec_other", encoded, signed("whsec_123", body, timestamp), now)).toBe(false);
    expect(stripeSignatureIsValid("whsec_123", new TextEncoder().encode('{"id":"evt_2"}'), signed("whsec_123", body, timestamp), now)).toBe(false);
    expect(stripeSignatureIsValid("whsec_123", encoded, signed("whsec_123", body, timestamp - 301), now)).toBe(false);
    expect(stripeSignatureIsValid("whsec_123", encoded, undefined, now)).toBe(false);
    expect(stripeSignatureIsValid("whsec_123", encoded, "garbage", now)).toBe(false);
  });
});
