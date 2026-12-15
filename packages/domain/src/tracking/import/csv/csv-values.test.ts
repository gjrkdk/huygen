import { describe, expect, it } from "vitest";
import { dateOrdersOf, readDate, readDuration } from "./csv-values";

describe("readDuration", () => {
  it.each([
    ["1.5", 90],
    ["1,5", 90],
    ["1:30", 90],
    ["01:30:00", 90],
    ["0:45", 45],
    [" 2 ", 120],
    ["0.1", 6],
    ["00:00:29", 0],
    ["00:00:30", 1],
    ["12:05:31", 726],
  ])("reads %j as %i minutes", (text, minutes) => {
    expect(readDuration(text)).toBe(minutes);
  });

  it.each(["", "abc", "1:75", "1.5.2", "-1", "1:30:75", "1h30"])("does not read %j", (text) => {
    expect(readDuration(text)).toBeNull();
  });
});

describe("dateOrdersOf", () => {
  it.each([
    ["2026-03-04", ["year_month_day"]],
    ["2026/03/04", ["year_month_day"]],
    ["2026-03-04T09:00:00Z", ["year_month_day"]],
    ["03/04/2026", ["day_month_year", "month_day_year"]],
    ["13/04/2026", ["day_month_year"]],
    ["04/13/2026", ["month_day_year"]],
    ["4.3.2026", ["day_month_year", "month_day_year"]],
    ["03-04-26 09:00", ["day_month_year", "month_day_year"]],
    ["2026-02-30", []],
    ["31/31/2026", []],
    ["yesterday", []],
  ])("reads %j in the orders %j", (text, orders) => {
    expect(dateOrdersOf(text)).toEqual(orders);
  });
});

describe("readDate", () => {
  it.each([
    ["2026-03-04", "year_month_day", "2026-03-04"],
    ["03/04/2026", "day_month_year", "2026-04-03"],
    ["03/04/2026", "month_day_year", "2026-03-04"],
    ["4.3.26", "day_month_year", "2026-03-04"],
    ["29/02/2028", "day_month_year", "2028-02-29"],
  ] as const)("reads %j written %s as %s", (text, order, date) => {
    expect(readDate(text, order)).toBe(date);
  });

  it("does not read a date in an order it is not written in", () => {
    expect(readDate("13/04/2026", "month_day_year")).toBeNull();
  });
});
