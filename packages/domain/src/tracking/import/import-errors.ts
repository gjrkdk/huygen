export class ImportNotFound extends Error {
  constructor() {
    super("This import has expired, was confirmed already or does not exist. Start the import again.");
  }
}

export class HarvestCredentialsRefused extends Error {
  constructor() {
    super("Harvest did not accept this token and account id.");
  }
}

export class ImportSourceUnavailable extends Error {
  constructor(source: string) {
    super(`${source} could not be reached. Try again in a moment.`);
  }
}

export class WorkspaceCountryMissing extends Error {
  constructor() {
    super("Set your company's country in Settings before importing; imported clients get it until you change them.");
  }
}

export class ImportNotUndoable extends Error {
  constructor() {
    super("This import was undone already or does not exist.");
  }
}

export class ImportOnInvoice extends Error {
  constructor() {
    super("Time from this import is on an invoice, so the import cannot be undone. Take that time off the draft, or credit the invoice, first.");
  }
}
