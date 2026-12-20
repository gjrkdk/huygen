import type { billingIntervals, subscriptionStatuses } from "@huygen/db";

export type SubscriptionStatus = (typeof subscriptionStatuses)[number];

export type BillingInterval = (typeof billingIntervals)[number];

export interface PricePerMember {
  amount: number;
  currency: string;
}

export interface Subscription {
  id: string;
  customerId: string;
  workspaceId: string | null;
  status: SubscriptionStatus;
  interval: BillingInterval;
  quantity: number;
  currentPeriodEnd: Date;
  cancelAt: Date | null;
  pricePerMember: PricePerMember | null;
}

export interface CheckoutRequest {
  workspaceId: string;
  interval: BillingInterval;
  quantity: number;
  customerEmail: string;
  customerId: string | null;
  trialEnd: Date | null;
  successUrl: string;
  cancelUrl: string;
}

export interface PortalRequest {
  customerId: string;
  returnUrl: string;
}

export interface BillingPort {
  startCheckout(request: CheckoutRequest): Promise<{ url: string }>;
  openPortal(request: PortalRequest): Promise<{ url: string }>;
  readSubscription(subscriptionId: string): Promise<Subscription>;
  changeQuantity(subscriptionId: string, quantity: number): Promise<void>;
  cancelSubscription(subscriptionId: string): Promise<void>;
}
