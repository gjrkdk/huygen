export function hostedFrom(environment: Readonly<Record<string, string | undefined>>) {
  const hosted = environment.HOSTED?.trim();
  if (!hosted || hosted === "false") return false;
  if (hosted === "true") return true;
  throw new Error(`HOSTED is "${hosted}"; leave it out, or set it to "true" or "false".`);
}
