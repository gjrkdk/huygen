import { describe, expect, it } from "vitest";
import { invalidHourlyRate, invalidUnitPrice } from "../lib/money";

describe("an amount typed into a form", () => {
  it("is asked for again with an example in its currency", () => {
    expect(invalidHourlyRate("USD")).toBe("Enter the hourly rate in USD, such as 95.50.");
    expect(invalidHourlyRate("JPY")).toBe("Enter the hourly rate in JPY, such as 9550.");
    expect(invalidUnitPrice("EUR")).toBe("Enter the unit price in EUR, such as 49.50, or -10.00 for a discount.");
    expect(invalidUnitPrice("ISK")).toBe("Enter the unit price in ISK, such as 4950, or -1000 for a discount.");
  });
});
