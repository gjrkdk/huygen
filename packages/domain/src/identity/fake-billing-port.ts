import type { BillingPort, CheckoutRequest, Subscription } from "./billing-port";

export const billingRefusal = "The billing provider refused the request.";

export function fakeBillingPort() {
  const checkouts: CheckoutRequest[] = [];
  const subscriptions = new Map<string, Subscription>();
  const reads: string[] = [];
  const quantityChanges: { subscriptionId: string; quantity: number }[] = [];
  const cancellations: string[] = [];
  let heldRead: Promise<void> | null = null;
  let refusing = false;
  const refuseIfAsked = () => {
    if (refusing) throw new Error(billingRefusal);
  };
  const port: BillingPort = {
    async startCheckout(request) {
      checkouts.push(request);
      return { url: `https://checkout.stripe.example/${checkouts.length}` };
    },
    async readSubscription(subscriptionId) {
      reads.push(subscriptionId);
      const subscription = subscriptions.get(subscriptionId);
      const hold = heldRead;
      heldRead = null;
      if (hold) await hold;
      if (!subscription) throw new Error(`No subscription ${subscriptionId}.`);
      return subscription;
    },
    async changeQuantity(subscriptionId, quantity) {
      refuseIfAsked();
      quantityChanges.push({ subscriptionId, quantity });
    },
    async cancelSubscription(subscriptionId) {
      refuseIfAsked();
      cancellations.push(subscriptionId);
    },
  };
  return {
    ...port,
    checkouts,
    subscriptions,
    reads,
    quantityChanges,
    cancellations,
    lastCheckout: () => checkouts.at(-1),
    keep(subscription: Subscription) {
      subscriptions.set(subscription.id, subscription);
    },
    refuse() {
      refusing = true;
    },
    holdNextRead() {
      let release!: () => void;
      heldRead = new Promise((resolve) => (release = resolve));
      return release;
    },
  };
}

export type FakeBillingPort = ReturnType<typeof fakeBillingPort>;
