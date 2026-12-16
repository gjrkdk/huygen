import { describe, expect, it } from "vitest";
import { nextInvoiceNumberOf } from "../lib/next-invoice-number";

describe("the next invoice number shown beside the numbering fields", () => {
  it("is numbered per year when the prefix is empty", () => {
    expect(nextInvoiceNumberOf("", "1002", 2026)).toBe("2026-1002");
    expect(nextInvoiceNumberOf("  ", "7", 2026)).toBe("2026-0007");
  });

  it("follows the prefix as typed", () => {
    expect(nextInvoiceNumberOf("INV-", "43", 2026)).toBe("INV-0043");
    expect(nextInvoiceNumberOf(" INV-", "43", 2026)).toBe("INV-0043");
  });

  it("is absent while the prefix or number cannot be used", () => {
    expect(nextInvoiceNumberOf("INV-1", "43", 2026)).toBeNull();
    expect(nextInvoiceNumberOf("", "", 2026)).toBeNull();
    expect(nextInvoiceNumberOf("", "0", 2026)).toBeNull();
    expect(nextInvoiceNumberOf("", "4.5", 2026)).toBeNull();
    expect(nextInvoiceNumberOf("", "1000000000", 2026)).toBeNull();
  });
});
