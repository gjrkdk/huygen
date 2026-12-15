export interface ImportedAmount {
  amount: number;
  currency: string;
}

export interface ImportedClient {
  sourceId: string;
  name: string;
  currency: string;
}

export interface ImportedProject {
  sourceId: string;
  clientSourceId: string;
  name: string;
  hourlyRate: ImportedAmount | null;
}

export interface ImportedTask {
  sourceId: string;
  name: string;
  billable: boolean;
}

export interface ImportedTimeEntry {
  sourceId: string;
  projectSourceId: string;
  taskSourceId: string | null;
  date: string;
  minutes: number;
  note: string | null;
  hourlyRate: ImportedAmount;
  invoiced?: { number: string | null };
}

export interface ImportData {
  clients: ImportedClient[];
  projects: ImportedProject[];
  tasks: ImportedTask[];
  timeEntries: ImportedTimeEntry[];
  invoiceNumbers?: string[];
}

export interface HarvestCredentials {
  token: string;
  accountId: string;
}

export type FetchHarvest = (credentials: HarvestCredentials) => Promise<ImportData>;
