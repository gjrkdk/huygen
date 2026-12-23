import { describe, expect, it } from "vitest";
import { formatLinePrice, formatMoney, formatRatesPerEuro, formatInvoicedElsewhere, formatTimeEntrySource, formatTimeInUtc } from "../src/format";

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
  it("names the app for MCP, says API for the REST API, names the tool of an import and says nothing for the web app", () => {
    expect(formatTimeEntrySource({ source: "mcp", sourceApp: "Claude" })).toBe("via Claude (MCP)");
    expect(formatTimeEntrySource({ source: "api", sourceApp: null })).toBe("via API");
    expect(formatTimeEntrySource({ source: "web", sourceApp: null })).toBeNull();
    expect(formatTimeEntrySource({ source: "import", sourceApp: "Harvest" })).toBe("Imported from Harvest");
    expect(formatTimeEntrySource({ source: "calendar", sourceApp: null })).toBe("From the calendar");
    expect(formatTimeEntrySource({ source: "activity", sourceApp: null })).toBe("From activity");
    expect(formatTimeEntrySource({ source: "agent", sourceApp: null })).toBe("From an agent session");
  });
});

describe("time invoiced in another tool in the time list", () => {
  it("names the tool and the invoice number when the tool gave one", () => {
    expect(formatInvoicedElsewhere({ tool: "Harvest", number: "1001" })).toBe("Invoiced in Harvest #1001");
    expect(formatInvoicedElsewhere({ tool: "Harvest", number: null })).toBe("Invoiced in Harvest");
  });
});

describe("a moment in the text for an agent", () => {
  it("is stated as hours and minutes in UTC, on the 24 hour clock", () => {
    expect(formatTimeInUtc(new Date("2026-12-15T21:05:42.000Z"))).toBe("21:05 UTC");
    expect(formatTimeInUtc(new Date("2026-12-16T00:30:00.000+01:00"))).toBe("23:30 UTC");
  });
});
