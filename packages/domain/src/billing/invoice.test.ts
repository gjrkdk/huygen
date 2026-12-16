import { describe, expect, it } from "vitest";
import type { UninvoicedTimeEntry } from "../tracking/invoiceable-time";
import { linesOf, totalsOf } from "./invoice";
import { standardTreatment } from "./tax";

const noRounding = { stepMinutes: null, direction: "up" } as const;

const website = { id: "website", name: "Website" };
const app = { id: "app", name: "App" };

const design = { id: "design", name: "Design" };
const review = { id: "review", name: "Review" };

function entry(
  id: string,
  project: { id: string; name: string },
  date: string,
  durationMinutes: number,
  rate: number,
  task: { id: string; name: string } | null = null,
) {
  return { id, project, task, date, durationMinutes, note: null, person: "Christiaan Huygens", hourlyRate: { amount: rate, currency: "EUR" } } satisfies UninvoicedTimeEntry;
}

describe("linesOf", () => {
  it("makes one line per project and copied rate, so a rate change inside the period starts a new line", () => {
    const entries = [
      entry("w1", website, "2026-11-02", 60, 9550),
      entry("a1", app, "2026-11-03", 30, 8000),
      entry("w2", website, "2026-11-10", 90, 9550),
      entry("w3", website, "2026-11-20", 120, 12000),
    ];

    const lines = linesOf(entries, 2100, noRounding, standardTreatment);

    expect(
      lines.map((line) => [line.project.name, line.minutes, line.rate.amount, line.vatRate, line.entries.map((e) => e.id)]),
    ).toEqual([
      ["App", 30, 8000, 2100, ["a1"]],
      ["Website", 150, 9550, 2100, ["w1", "w2"]],
      ["Website", 120, 12000, 2100, ["w3"]],
    ]);
  });

  it("makes one line per project, task and copied rate, with entries without a task on their own line", () => {
    const entries = [
      entry("w1", website, "2026-11-02", 60, 9550, review),
      entry("w2", website, "2026-11-03", 30, 9550, design),
      entry("w3", website, "2026-11-04", 45, 9550),
      entry("w4", website, "2026-11-05", 15, 9550, review),
      entry("w5", website, "2026-11-06", 20, 12000, review),
    ];

    const lines = linesOf(entries, 2100, noRounding, standardTreatment);

    expect(lines.map((line) => [line.task?.name ?? null, line.minutes, line.rate.amount, line.entries.map((e) => e.id)])).toEqual([
      [null, 45, 9550, ["w3"]],
      ["Design", 30, 9550, ["w2"]],
      ["Review", 75, 9550, ["w1", "w4"]],
      ["Review", 20, 12000, ["w5"]],
    ]);
  });

  it.each([
    [60, 9550, 9550],
    [90, 9550, 14325],
    [20, 9550, 3183],
    [10, 9550, 1592],
    [1, 3030, 51],
    [1, 3000, 50],
    [7, 100, 12],
    [30, 1, 1],
    [20, 1, 0],
  ])("charges %i minutes at %i cents an hour as %i cents, rounded half up", (minutes, rate, cents) => {
    const [line] = linesOf([entry("e", website, "2026-11-02", minutes, rate)], 2100, noRounding, standardTreatment);

    expect(line!.amount).toEqual({ amount: cents, currency: "EUR" });
  });
});

describe("totalsOf", () => {
  const euros = (amount: number) => ({ amount, currency: "EUR" as const });

  it("calculates VAT per tax category and rate over the sum of the lines with both, rounded half up", () => {
    const lines = [
      { amount: euros(1002), vatRate: 2100, taxCategory: "S" as const },
      { amount: euros(1950), vatRate: 900, taxCategory: "S" as const },
      { amount: euros(1002), vatRate: 2100, taxCategory: "S" as const },
    ];

    expect(totalsOf(lines, "EUR")).toEqual({
      subtotal: euros(3954),
      vat: [
        { category: "S", rate: 2100, base: euros(2004), amount: euros(421) },
        { category: "S", rate: 900, base: euros(1950), amount: euros(176) },
      ],
      total: euros(4551),
    });
  });

  it("charges no VAT at a rate of zero", () => {
    expect(totalsOf([{ amount: euros(12345), vatRate: 0, taxCategory: "Z" }], "EUR")).toEqual({
      subtotal: euros(12345),
      vat: [{ category: "Z", rate: 0, base: euros(12345), amount: euros(0) }],
      total: euros(12345),
    });
  });

  it("keeps lines of different tax categories at the same rate apart", () => {
    const lines = [
      { amount: euros(1000), vatRate: 0, taxCategory: "Z" as const },
      { amount: euros(2000), vatRate: 0, taxCategory: "E" as const },
      { amount: euros(500), vatRate: 0, taxCategory: "Z" as const },
    ];

    expect(totalsOf(lines, "EUR").vat).toEqual([
      { category: "E", rate: 0, base: euros(2000), amount: euros(0) },
      { category: "Z", rate: 0, base: euros(1500), amount: euros(0) },
    ]);
  });
});
