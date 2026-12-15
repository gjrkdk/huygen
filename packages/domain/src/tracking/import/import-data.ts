export interface ImportedAmount {
  amount: number;
  currency: string;
}

export interface ImportedPerson {
  sourceId: string;
  name: string;
}

export interface ImportedClient {
  sourceId: string;
  name: string;
  currency: string;
}

export interface ImportedProjectTask {
  taskSourceId: string;
  hourlyRate: ImportedAmount | null;
}

export type ImportedBilling = "hourly" | "fixed_fee" | "without_rate";

export interface ImportedProject {
  sourceId: string;
  clientSourceId: string;
  name: string;
  hourlyRate: ImportedAmount | null;
  hourlyRateByPerson?: Record<string, ImportedAmount | null>;
  billing?: ImportedBilling;
  tasks?: ImportedProjectTask[];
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
  personSourceId?: string;
  date: string;
  minutes: number;
  note: string | null;
  hourlyRate: ImportedAmount;
  invoiced?: { number: string | null };
}

export interface ImportedRunningTimer {
  projectSourceId: string;
  personSourceId?: string;
}

export interface ImportData {
  people?: ImportedPerson[];
  person?: string;
  billingSettingsHidden?: boolean;
  clients: ImportedClient[];
  projects: ImportedProject[];
  tasks: ImportedTask[];
  timeEntries: ImportedTimeEntry[];
  invoiceNumbers?: string[];
  runningTimers?: ImportedRunningTimer[];
}

export interface HarvestCredentials {
  token: string;
  accountId: string;
}

export type FetchHarvest = (credentials: HarvestCredentials) => Promise<ImportData>;
