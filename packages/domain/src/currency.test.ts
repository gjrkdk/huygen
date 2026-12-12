import { describe, expect, it } from "vitest";
import { currencies, decimalOfMinorUnits, decimalsOf, formattedMoney, isCurrency, minorUnitsFrom } from "./currency";

describe("the currencies an invoice can be in", () => {
  it("are EUR and the 29 currencies the ECB publishes a reference rate for, without the Bulgarian lev", () => {
    expect(currencies).toHaveLength(30);
    expect(currencies).toEqual(expect.arrayContaining(["EUR", "USD", "GBP", "JPY", "ISK", "SEK", "PLN", "CHF", "ZAR"]));
    expect(isCurrency("BGN")).toBe(false);
    expect(isCurrency("RUB")).toBe(false);
  });

  it("have the decimals of ISO 4217: none for the yen, the krona and the won", () => {
    expect(decimalsOf("EUR")).toBe(2);
    expect(decimalsOf("USD")).toBe(2);
    expect(decimalsOf("JPY")).toBe(0);
    expect(decimalsOf("ISK")).toBe(0);
    expect(decimalsOf("KRW")).toBe(0);
  });
});

describe("an amount in minor units", () => {
  it("is written as a decimal with the currency's decimals", () => {
    expect(decimalOfMinorUnits(123456, "EUR")).toBe("1234.56");
    expect(decimalOfMinorUnits(-5, "USD")).toBe("-0.05");
    expect(decimalOfMinorUnits(15000, "JPY")).toBe("15000");
    expect(decimalOfMinorUnits(-15000, "JPY")).toBe("-15000");
  });

  it("is read from what a person types, with no more decimals than the currency has", () => {
    expect(minorUnitsFrom("95.5", "EUR")).toBe(9550);
    expect(minorUnitsFrom("95,50", "USD")).toBe(9550);
    expect(minorUnitsFrom("-10", "EUR")).toBe(-1000);
    expect(minorUnitsFrom("15000", "JPY")).toBe(15000);
    expect(minorUnitsFrom("150.5", "JPY")).toBeUndefined();
    expect(minorUnitsFrom("1.234", "EUR")).toBeUndefined();
    expect(minorUnitsFrom("ten", "EUR")).toBeUndefined();
  });
});

describe("an amount written for people", () => {
  it("has the sign and the notation of the locale, and the decimals of the currency", () => {
    expect(formattedMoney("en-GB", { amount: 123456, currency: "USD" })).toBe("US$1,234.56");
    expect(formattedMoney("nl-NL", { amount: 123456, currency: "EUR" })).toBe("€\u00a01.234,56");
    expect(formattedMoney("de-DE", { amount: 123456, currency: "USD" })).toBe("1.234,56\u00a0$");
    expect(formattedMoney("en-GB", { amount: 22500, currency: "JPY" })).toBe("JP¥22,500");
    expect(formattedMoney("fr-FR", { amount: -22500, currency: "JPY" })).toBe("-22\u202f500\u00a0JPY");
  });
});
