import { describe, expect, it } from "vitest";
import { rateHistoryOf } from "../app/(signed-in)/projects/rate-history";

const euros = (amount: number) => ({ amount, currency: "EUR" });
const design = { id: "design", name: "Design" };
const development = { id: "development", name: "Development" };

describe("rateHistoryOf", () => {
  it("lists project rates newest first and marks the one that applies today", () => {
    const history = rateHistoryOf(
      {
        rates: [
          { hourlyRate: euros(7000), startsOn: "2026-01-01" },
          { hourlyRate: euros(9000), startsOn: "2026-12-09" },
          { hourlyRate: euros(8000), startsOn: "2026-12-03" },
          { hourlyRate: euros(12000), startsOn: "2027-01-01" },
        ],
        taskRates: [],
        memberRates: [],
      },
      "2026-12-09",
    );
    expect(history.project.map(({ startsOn, applies }) => [startsOn, applies])).toEqual([
      ["2027-01-01", false],
      ["2026-12-09", true],
      ["2026-12-03", false],
      ["2026-01-01", false],
    ]);
  });

  it("groups task rates under their task, newest first per task, and marks the one that applies today", () => {
    const history = rateHistoryOf(
      {
        rates: [{ hourlyRate: euros(7000), startsOn: "2026-01-01" }],
        taskRates: [
          { task: development, hourlyRate: euros(10000), startsOn: "2026-12-01" },
          { task: design, hourlyRate: euros(9000), startsOn: "2026-12-09" },
          { task: development, hourlyRate: euros(11000), startsOn: "2026-12-05" },
          { task: design, hourlyRate: euros(8000), startsOn: "2027-02-01" },
        ],
        memberRates: [],
      },
      "2026-12-09",
    );
    expect(
      history.byTask.map(({ task, rates }) => [task.name, rates.map(({ startsOn, applies }) => [startsOn, applies])]),
    ).toEqual([
      [
        "Design",
        [
          ["2027-02-01", false],
          ["2026-12-09", true],
        ],
      ],
      [
        "Development",
        [
          ["2026-12-05", true],
          ["2026-12-01", false],
        ],
      ],
    ]);
  });

  it("marks the earliest project rate when every project rate starts in the future", () => {
    const history = rateHistoryOf(
      {
        rates: [
          { hourlyRate: euros(9000), startsOn: "2027-03-01" },
          { hourlyRate: euros(8000), startsOn: "2027-01-01" },
        ],
        taskRates: [],
        memberRates: [],
      },
      "2026-12-09",
    );
    expect(history.project.map(({ startsOn, applies }) => [startsOn, applies])).toEqual([
      ["2027-03-01", false],
      ["2027-01-01", true],
    ]);
  });

  it("marks nothing for a task whose rates all start in the future", () => {
    const history = rateHistoryOf(
      { rates: [], taskRates: [{ task: design, hourlyRate: euros(8000), startsOn: "2027-02-01" }], memberRates: [] },
      "2026-12-09",
    );
    expect(history.byTask[0]!.rates.map(({ applies }) => applies)).toEqual([false]);
  });

  it("groups the rates of people on the project under their person, by name, and marks the one that applies today", () => {
    const grace = { id: "grace", name: "Grace Hopper" };
    const ada = { id: "ada", name: "Ada Lovelace" };
    const history = rateHistoryOf(
      {
        rates: [{ hourlyRate: euros(7000), startsOn: "2026-01-01" }],
        taskRates: [],
        memberRates: [
          { person: grace, hourlyRate: euros(15000), startsOn: "2026-12-01" },
          { person: ada, hourlyRate: euros(14000), startsOn: "2027-01-01" },
          { person: grace, hourlyRate: euros(16000), startsOn: "2026-12-05" },
        ],
      },
      "2026-12-09",
    );
    expect(
      history.byPerson.map(({ person, rates }) => [person.name, rates.map(({ startsOn, applies }) => [startsOn, applies])]),
    ).toEqual([
      ["Ada Lovelace", [["2027-01-01", false]]],
      [
        "Grace Hopper",
        [
          ["2026-12-05", true],
          ["2026-12-01", false],
        ],
      ],
    ]);
  });
});
