import type { BillingPort, CheckoutRequest, Subscription } from "./billing-port";

export function fakeBillingPort() {
  const checkouts: CheckoutRequest[] = [];
  const subscriptions = new Map<string, Subscription>();
  const port: BillingPort = {
    async startCheckout(request) {
      checkouts.push(request);
      return { url: `https://checkout.stripe.example/${checkouts.length}` };
    },
    async readSubscription(subscriptionId) {
      const subscription = subscriptions.get(subscriptionId);
      if (!subscription) throw new Error(`No subscription ${subscriptionId}.`);
      return subscription;
    },
  };
  return {
    ...port,
    checkouts,
    subscriptions,
    lastCheckout: () => checkouts.at(-1),
    keep(subscription: Subscription) {
      subscriptions.set(subscription.id, subscription);
    },
  };
}

export type FakeBillingPort = ReturnType<typeof fakeBillingPort>;
