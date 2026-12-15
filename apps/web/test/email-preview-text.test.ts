import { describe, expect, it } from "vitest";
import { emailPreviewText } from "../app/(signed-in)/invoices/[id]/email-preview-text";

const text = "Hello,\n\nPlease find attached invoice 2026-0004.\n\nKind regards,\nGent Studio";

describe("emailPreviewText", () => {
  it("is the text as it is when there is no extra line", () => {
    expect(emailPreviewText(text, "")).toBe(text);
    expect(emailPreviewText(text, "   ")).toBe(text);
  });

  it("puts the extra line as its own paragraph before the closing", () => {
    expect(emailPreviewText(text, "Thank you.")).toBe(
      "Hello,\n\nPlease find attached invoice 2026-0004.\n\nThank you.\n\nKind regards,\nGent Studio",
    );
  });

  it("trims the extra line as the email does", () => {
    expect(emailPreviewText(text, "  Thank you.  ")).toContain("\n\nThank you.\n\nKind regards,");
  });
});
