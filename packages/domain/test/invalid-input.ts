import { expect } from "vitest";
import { InvalidInput } from "../src/invalid-input";

export async function invalidFieldsOf(attempt: Promise<unknown>) {
  const error = await attempt.then(
    () => undefined,
    (rejection: unknown) => rejection,
  );
  expect(error).toBeInstanceOf(InvalidInput);
  return (error as InvalidInput).fields;
}
