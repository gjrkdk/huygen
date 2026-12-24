export interface ProjectUse {
  time: boolean;
  invoices: boolean;
}

function reasonOf({ time, invoices }: ProjectUse) {
  return [...(time ? ["has time entries or a running timer"] : []), ...(invoices ? ["is on an invoice or a draft"] : [])].join(" and ");
}

export class ProjectInUse extends Error {
  constructor(use: ProjectUse) {
    super(`This project ${reasonOf(use)}, so it cannot be deleted.`);
  }
}
