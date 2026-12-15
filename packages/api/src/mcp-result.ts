import { InvalidInput } from "@huygen/domain";
import { isUseCaseProblem } from "./errors";

export const unexpectedProblem = "Huygen could not do this. Try again later.";

function problemText(error: unknown) {
  if (error instanceof InvalidInput) return Object.values(error.fields as Record<string, string>).join(" ");
  if (isUseCaseProblem(error)) return error.message;
  console.error(error);
  return unexpectedProblem;
}

export async function toolResult<T extends object>(read: () => Promise<T>, textOf: (result: T) => string) {
  try {
    const structuredContent = await read();
    return { content: [{ type: "text" as const, text: textOf(structuredContent) }], structuredContent };
  } catch (error) {
    return { content: [{ type: "text" as const, text: problemText(error) }], isError: true };
  }
}
