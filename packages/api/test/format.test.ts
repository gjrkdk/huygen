import { describe, expect, it } from "vitest";
import { formatLinePrice, formatMoney, formatRatesPerEuro, formatTimeInUtc } from "../src/format";

describe("an amount in the app", () => {
  it("is written in the app's English notation whatever the language of its invoice", () => {
    expect(formatMoney({ amount: 55000, currency: "EUR" })).toBe("€550.00");
    expect(formatMoney({ amount: 108900, currency: "USD" })).toBe("US$1,089.00");
    expect(formatMoney({ amount: 145200, currency: "JPY" })).toBe("JP¥145,200");
    expect(formatLinePrice({ kind: "manual", quantity: "1", unitPrice: { amount: 108900, currency: "USD" } })).toBe("US$1,089.00");
  });
});

describe("the rate of a conversion in the app", () => {
  it("is stated as the euro rates the ECB publishes", () => {
    expect(formatRatesPerEuro([{ currency: "USD", perEuro: "1.1652" }])).toBe("1 EUR = 1.1652 USD");
    expect(formatRatesPerEuro([{ currency: "SEK", perEuro: "10.2551" }])).toBe("1 EUR = 10.2551 SEK");
    expect(formatRatesPerEuro([
      { currency: "USD", perEuro: "1.0833" },
      { currency: "SEK", perEuro: "10.9875" },
    ])).toBe("1 EUR = 1.0833 USD = 10.9875 SEK");
  });
});

describe("a moment in the text for an agent", () => {
  it("is stated as hours and minutes in UTC, on the 24 hour clock", () => {
    expect(formatTimeInUtc(new Date("2026-12-15T21:05:42.000Z"))).toBe("21:05 UTC");
    expect(formatTimeInUtc(new Date("2026-12-16T00:30:00.000+01:00"))).toBe("23:30 UTC");
  });
});
