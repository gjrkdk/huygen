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
