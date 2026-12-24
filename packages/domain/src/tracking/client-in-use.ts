export interface ClientUse {
  projects: boolean;
  invoices: boolean;
}

function reasonOf({ projects, invoices }: ClientUse) {
  return [...(projects ? ["projects"] : []), ...(invoices ? ["invoices or drafts"] : [])].join(" and ");
}

export class ClientInUse extends Error {
  constructor(use: ClientUse) {
    super(`This client has ${reasonOf(use)}, so it cannot be deleted.`);
  }
}
