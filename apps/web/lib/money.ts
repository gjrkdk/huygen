export const invalidEuros = "Enter the hourly rate in euros, such as 95.50.";

const euros = /^(-?)(\d+)(?:[.,](\d{1,2}))?$/;

export function centsFromEuros(input: string) {
  const match = euros.exec(input.trim());
  if (!match) return undefined;
  const [, sign, whole, fraction = ""] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return sign ? -cents : cents;
}

export function eurosFromCents(cents: number) {
  const whole = Math.trunc(Math.abs(cents) / 100);
  const fraction = String(Math.abs(cents) % 100).padStart(2, "0");
  return `${cents < 0 ? "-" : ""}${whole}.${fraction}`;
}

export function formatMoney({ amount, currency }: { amount: number; currency: string }) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount / 100);
}
