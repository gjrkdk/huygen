import { InvalidInput, NoExchangeRate } from "@huygen/domain";
import { isUseCaseProblem } from "./errors";

export const unexpectedProblem = "Huygen could not do this. Try again later.";

function problemText(error: unknown) {
  if (error instanceof InvalidInput) return Object.values(error.fields as Record<string, string>).join(" ");
  if (error instanceof NoExchangeRate) {
    return `${error.message} To finalise at a rate entered by hand, give manualRate with the units of each of these currencies for one euro: ${error.currencies.join(", ")}.`;
  }
  if (isUseCaseProblem(error)) return error.message;
  console.error(error);
  return unexpectedProblem;
}

export async function toolResult<T extends object>(read: () => Promise<T>, textOf: (result: T) => string | Promise<string>) {
  try {
    const structuredContent = await read();
    return { content: [{ type: "text" as const, text: await textOf(structuredContent) }], structuredContent };
  } catch (error) {
    return { content: [{ type: "text" as const, text: problemText(error) }], isError: true };
  }
}
