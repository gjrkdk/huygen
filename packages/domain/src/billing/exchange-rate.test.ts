import { closeDatabase, createDatabase, sql } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { fakeEcb, unreachableEcb } from "../../test/fake-ecb";
import { addDays, todayInUtc } from "../calendar-date";
import { convertAmount, exchangeRate, unitRateOf, type ExchangeRate } from "./exchange-rate";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

describe("the exchange rate of a day", () => {
  it("fetches the ECB history once and answers a stored day without fetching again", async () => {
    const ecb = fakeEcb([
      { date: "2025-03-11", perEuro: { USD: "1.0892", JPY: "160.66" } },
      { date: "2025-03-10", perEuro: { USD: "1.0833", JPY: "159.45" } },
    ]);

    const first = await exchangeRate(database, ecb.fetchReferenceRates, { from: "EUR", to: "USD", date: "2025-03-10" });
    const second = await exchangeRate(database, unreachableEcb().fetchReferenceRates, {
      from: "EUR",
      to: "JPY",
      date: "2025-03-11",
    });

    expect(ecb.fetches).toBe(1);
    expect(first).toEqual({
      from: "EUR",
      to: "USD",
      date: "2025-03-10",
      source: "ecb",
      perEuro: { from: "1", to: "1.0833" },
    });
    expect(second).toMatchObject({ date: "2025-03-11", perEuro: { from: "1", to: "160.66" } });
  });

  it("uses the last published day before a weekend or a TARGET holiday", async () => {
    const ecb = fakeEcb([
      { date: "2025-04-22", perEuro: { USD: "1.1499" } },
      { date: "2025-04-17", perEuro: { USD: "1.1373" } },
      { date: "2025-04-16", perEuro: { USD: "1.1355" } },
    ]);
    const usdOn = (date: string) => exchangeRate(database, ecb.fetchReferenceRates, { from: "EUR", to: "USD", date });

    expect(await usdOn("2025-04-18")).toMatchObject({ date: "2025-04-17", perEuro: { to: "1.1373" } });
    expect(await usdOn("2025-04-20")).toMatchObject({ date: "2025-04-17", perEuro: { to: "1.1373" } });
    expect(await usdOn("2025-04-21")).toMatchObject({ date: "2025-04-17", perEuro: { to: "1.1373" } });
    expect(await usdOn("2025-04-22")).toMatchObject({ date: "2025-04-22", perEuro: { to: "1.1499" } });
    expect(ecb.fetches).toBe(1);
  });

  it("answers a day after the last published one from storage once the ECB was asked after that day", async () => {
    const ecb = fakeEcb([{ date: "2024-12-20", perEuro: { USD: "1.0390" } }]);

    const saturday = await exchangeRate(database, ecb.fetchReferenceRates, { from: "EUR", to: "USD", date: "2024-12-21" });
    const sunday = await exchangeRate(database, unreachableEcb().fetchReferenceRates, {
      from: "EUR",
      to: "USD",
      date: "2024-12-22",
    });

    expect(saturday).toMatchObject({ date: "2024-12-20", perEuro: { to: "1.0390" } });
    expect(sunday).toMatchObject({ date: "2024-12-20", perEuro: { to: "1.0390" } });
    expect(ecb.fetches).toBe(1);
  });

  it("asks the ECB again for a day after the last published one while that day is not over", async () => {
    const today = todayInUtc();
    const ecb = fakeEcb([{ date: addDays(today, -1), perEuro: { USD: "1.0820" } }]);
    const usdToday = () => exchangeRate(database, ecb.fetchReferenceRates, { from: "EUR", to: "USD", date: today });

    expect(await usdToday()).toMatchObject({ date: addDays(today, -1), perEuro: { to: "1.0820" } });
    expect(await usdToday()).toMatchObject({ date: addDays(today, -1), perEuro: { to: "1.0820" } });
    expect(ecb.fetches).toBe(2);
  });

  it("asks the ECB again for a day longer after the last published one than the Easter closure", async () => {
    const ecb = fakeEcb([{ date: "2024-07-05", perEuro: { USD: "1.0819" } }]);
    const usdOn = (date: string) => exchangeRate(database, ecb.fetchReferenceRates, { from: "EUR", to: "USD", date });

    await usdOn("2024-07-10");
    await usdOn("2024-07-09");
    expect(ecb.fetches).toBe(1);
    expect(await usdOn("2024-07-10")).toMatchObject({ date: "2024-07-05", perEuro: { to: "1.0819" } });
    expect(ecb.fetches).toBe(2);
  });

  it("answers rate 1 between a currency and itself without asking the ECB", async () => {
    const ecb = unreachableEcb();

    const rate = await exchangeRate(database, ecb.fetchReferenceRates, { from: "EUR", to: "EUR", date: "2023-01-02" });

    expect(rate).toEqual({ from: "EUR", to: "EUR", date: "2023-01-02", source: "ecb", perEuro: { from: "1", to: "1" } });
    expect(convertAmount(12_345, rate!)).toBe(12_345);
    expect(ecb.fetches).toBe(0);
  });

  it("goes through the euro rates of the same day between two currencies other than the euro", async () => {
    const ecb = fakeEcb([
      { date: "2025-05-06", perEuro: { USD: "1.1360", GBP: "0.8497" } },
      { date: "2025-05-05", perEuro: { USD: "1.1330", GBP: "0.8510" } },
    ]);

    const rate = await exchangeRate(database, ecb.fetchReferenceRates, { from: "USD", to: "GBP", date: "2025-05-06" });

    expect(rate).toEqual({
      from: "USD",
      to: "GBP",
      date: "2025-05-06",
      source: "ecb",
      perEuro: { from: "1.1360", to: "0.8497" },
    });
  });

  it("reports that no rate is known without a stored rate and without the ECB", async () => {
    const rate = await exchangeRate(database, unreachableEcb().fetchReferenceRates, {
      from: "EUR",
      to: "USD",
      date: "2024-06-14",
    });

    expect(rate).toBeNull();
  });

  it("reports that no rate is known for a day before the history the ECB returns", async () => {
    const ecb = fakeEcb([{ date: "2024-09-02", perEuro: { USD: "1.1067" } }]);

    const rate = await exchangeRate(database, ecb.fetchReferenceRates, { from: "EUR", to: "USD", date: "2024-08-30" });

    expect(rate).toBeNull();
  });

  it("reports that no rate is known for a currency the ECB did not publish that day", async () => {
    const ecb = fakeEcb([{ date: "2024-10-01", perEuro: { USD: "1.1105" } }]);

    const rate = await exchangeRate(database, ecb.fetchReferenceRates, { from: "EUR", to: "XAU", date: "2024-10-01" });

    expect(rate).toBeNull();
  });
});

describe("the stored reference rates", () => {
  it("can be added to by the app but never changed or removed", async () => {
    await exchangeRate(database, fakeEcb([{ date: "2024-11-04", perEuro: { USD: "1.0875" } }]).fetchReferenceRates, {
      from: "EUR",
      to: "USD",
      date: "2024-11-04",
    });

    const refused = { cause: { message: expect.stringMatching(/permission denied/) } };
    await expect(database.execute(sql`update reference_rates set per_euro = 2`)).rejects.toMatchObject(refused);
    await expect(database.execute(sql`delete from reference_rates`)).rejects.toMatchObject(refused);
    await expect(database.execute(sql`delete from reference_rate_fetches`)).rejects.toMatchObject(refused);
  });
});

describe("converting an amount in minor units", () => {
  const rate = (from: string, to: string, perEuro: ExchangeRate["perEuro"]): ExchangeRate => ({
    from,
    to,
    date: "2025-05-06",
    source: "ecb",
    perEuro,
  });

  it("rounds half up to the cent", () => {
    const eurToUsd = rate("EUR", "USD", { from: "1", to: "1.1" });

    expect(convertAmount(10_000, rate("EUR", "USD", { from: "1", to: "1.0833" }))).toBe(10_833);
    expect(convertAmount(5, eurToUsd)).toBe(6);
    expect(convertAmount(14, eurToUsd)).toBe(15);
    expect(convertAmount(-5, eurToUsd)).toBe(-6);
  });

  it("rounds half up to a currency without decimals, in both directions", () => {
    expect(convertAmount(12_345, rate("EUR", "JPY", { from: "1", to: "160.66" }))).toBe(19_833);
    expect(convertAmount(100, rate("EUR", "JPY", { from: "1", to: "150.5" }))).toBe(151);
    expect(convertAmount(1_000, rate("JPY", "EUR", { from: "160", to: "1" }))).toBe(625);
    expect(convertAmount(4, rate("JPY", "EUR", { from: "160", to: "1" }))).toBe(3);
    expect(convertAmount(50_000, rate("ISK", "EUR", { from: "146.30", to: "1" }))).toBe(34_176);
  });

  it("converts between two currencies other than the euro through their euro rates", () => {
    expect(convertAmount(10_000, rate("USD", "GBP", { from: "1.1360", to: "0.8497" }))).toBe(7_480);
    expect(convertAmount(10_000, rate("USD", "JPY", { from: "1.1360", to: "162.05" }))).toBe(14_265);
  });
});

describe("the rate of one unit of a currency in another", () => {
  const rate = (from: string, to: string, perEuro: { from: string; to: string }): ExchangeRate => ({
    from,
    to,
    date: "2025-03-10",
    source: "ecb",
    perEuro,
  });

  it("is the euro rate itself from the euro, and its inverse to the euro, to six decimals", () => {
    expect(unitRateOf(rate("EUR", "SEK", { from: "1", to: "10.2551" }))).toBe("10.2551");
    expect(unitRateOf(rate("USD", "EUR", { from: "1.0914", to: "1" }))).toBe("0.916254");
    expect(unitRateOf(rate("USD", "EUR", { from: "1.25", to: "1" }))).toBe("0.8");
  });

  it("goes through the euro between two other currencies", () => {
    expect(unitRateOf(rate("USD", "SEK", { from: "1.0833", to: "10.9875" }))).toBe("10.14262");
    expect(unitRateOf(rate("JPY", "PLN", { from: "159.45", to: "4.18" }))).toBe("0.026215");
  });
});
