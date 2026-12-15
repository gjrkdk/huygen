import { describe, expect, it } from "vitest";
import { formatLinePrice, formatMoney, formatRatesPerEuro, formatTimeEntrySource } from "../src/format";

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

describe("the source of a time entry in the time list", () => {
  it("names the app for MCP, says API for the REST API and says nothing for the web app", () => {
    expect(formatTimeEntrySource({ source: "mcp", sourceApp: "Claude" })).toBe("via Claude (MCP)");
    expect(formatTimeEntrySource({ source: "api", sourceApp: null })).toBe("via API");
    expect(formatTimeEntrySource({ source: "web", sourceApp: null })).toBeNull();
  });
});
