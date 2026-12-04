export class InvalidInput<Field extends string = string> extends Error {
  constructor(readonly fields: Partial<Record<Field, string>>) {
    super("Some fields are not filled in correctly.");
  }
}
