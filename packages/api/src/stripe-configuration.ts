export interface StripeConfiguration {
  secretKey: string;
  webhookSecret: string;
  priceMonthly: string;
  priceYearly: string;
}

const variables = {
  secretKey: "STRIPE_SECRET_KEY",
  webhookSecret: "STRIPE_WEBHOOK_SECRET",
  priceMonthly: "STRIPE_PRICE_MONTHLY",
  priceYearly: "STRIPE_PRICE_YEARLY",
} as const satisfies Record<keyof StripeConfiguration, string>;

function inEnglishList(names: string[]) {
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function stripeConfigurationFrom(environment: Readonly<Record<string, string | undefined>>): StripeConfiguration | null {
  const values = Object.fromEntries(
    Object.entries(variables).map(([key, name]) => [key, environment[name]?.trim() || undefined]),
  ) as Record<keyof StripeConfiguration, string | undefined>;
  const names = Object.entries(variables) as [keyof StripeConfiguration, string][];
  const missing = names.filter(([key]) => values[key] === undefined).map(([, name]) => name);
  const set = names.filter(([key]) => values[key] !== undefined).map(([, name]) => name);
  if (set.length === 0) return null;
  if (missing.length > 0) {
    throw new Error(
      `Billing needs all four Stripe variables; set ${inEnglishList(missing)}, or leave out ${inEnglishList(set)} to run without billing.`,
    );
  }
  return values as StripeConfiguration;
}
