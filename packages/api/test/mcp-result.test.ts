import { InvalidInput, InvoiceNotFound } from "@huygen/domain";
import { describe, expect, it, vi } from "vitest";
import { toolResult, unexpectedProblem } from "../src/mcp-result";

const text = () => "unused";

describe("toolResult", () => {
  it("gives the model the use case's own message for a known problem", async () => {
    const result = await toolResult(() => Promise.reject(new InvoiceNotFound()), text);

    expect(result).toEqual({ content: [{ type: "text", text: "There is no such invoice." }], isError: true });
  });

  it("gives every field message of invalid input", async () => {
    const result = await toolResult(() => Promise.reject(new InvalidInput({ from: "Enter the first day.", to: "Enter the last day." })), text);

    expect(result).toEqual({ content: [{ type: "text", text: "Enter the first day. Enter the last day." }], isError: true });
  });

  it("logs an unexpected error and keeps its message from the model", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error('relation "time_entries" does not exist');

    const result = await toolResult(() => Promise.reject(failure), text);

    expect(result).toEqual({ content: [{ type: "text", text: unexpectedProblem }], isError: true });
    expect(logged).toHaveBeenCalledWith(failure);
    logged.mockRestore();
  });
});
