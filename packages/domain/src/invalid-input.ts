export class InvalidInput<Field extends string = string> extends Error {
  constructor(readonly fields: Partial<Record<Field, string>>) {
    super("Some fields are not filled in correctly.");
  }
}

export function rejectInvalid<Field extends string>(problems: Partial<Record<Field, string | undefined>>) {
  const fields = Object.fromEntries(Object.entries(problems).filter(([, message]) => message)) as Partial<
    Record<Field, string>
  >;
  if (Object.keys(fields).length > 0) throw new InvalidInput(fields);
}
