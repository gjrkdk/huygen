import { HarvestCredentialsRefused, ImportSourceUnavailable, type FetchHarvest, type HarvestCredentials, type ImportData } from "@huygen/domain";
import { decimalsOf } from "@huygen/domain/currency";

const officialApi = "https://api.harvestapp.com/v2";
const timeoutMilliseconds = 30_000;
const perPage = "per_page=2000";
const userAgent = "Huygen (https://github.com/gjrkdk/huygen)";
const longestDayInMinutes = 24 * 60;

interface HarvestClient {
  id: number;
  name: string;
  currency: string;
}

interface HarvestProject {
  id: number;
  name: string;
  client: { id: number; currency?: string };
  hourly_rate: number | null;
}

interface HarvestTask {
  id: number;
  name: string;
  billable_by_default: boolean;
}

interface HarvestTimeEntry {
  id: number;
  spent_date: string;
  project: { id: number };
  task: { id: number } | null;
  hours: number;
  notes: string | null;
  is_running: boolean;
  billable: boolean;
  billable_rate: number | null;
  is_billed: boolean;
  invoice: { number: string } | null;
}

interface HarvestInvoice {
  number: string;
  state: string;
}

function invoicedOf({ is_billed, invoice }: HarvestTimeEntry) {
  if (invoice) return { invoiced: { number: invoice.number } };
  return is_billed ? { invoiced: { number: null } } : {};
}

function invoiceNumbersOf(invoices: HarvestInvoice[] | null, timeEntries: HarvestTimeEntry[]) {
  const numbers = invoices
    ? invoices.filter(({ state }) => state !== "draft").map(({ number }) => number)
    : timeEntries.flatMap(({ invoice }) => (invoice ? [invoice.number] : []));
  return [...new Set(numbers)];
}

function amountIn(currency: string, amount: number) {
  return { amount: Math.round(amount * 10 ** decimalsOf(currency)), currency };
}

const harvestUnavailable = () => new ImportSourceUnavailable("Harvest");

function harvestRequests(fetchImplementation: typeof fetch, baseUrl: string, { token, accountId }: HarvestCredentials) {
  async function get(url: string) {
    if (!url.startsWith(`${baseUrl}/`)) throw harvestUnavailable();
    const response = await fetchImplementation(url, {
      headers: { authorization: `Bearer ${token}`, "harvest-account-id": accountId, "user-agent": userAgent },
      signal: AbortSignal.timeout(timeoutMilliseconds),
    }).catch(() => {
      throw harvestUnavailable();
    });
    if (response.status === 401 || response.status === 403) throw new HarvestCredentialsRefused();
    if (!response.ok) throw harvestUnavailable();
    return (await response.json().catch(() => {
      throw harvestUnavailable();
    })) as Record<string, unknown>;
  }

  async function all<Item>(path: string, key: string) {
    const records: Item[] = [];
    let url: string | null = `${baseUrl}${path}`;
    while (url) {
      const page = await get(url);
      records.push(...(page[key] as Item[]));
      url = (page.links as { next: string | null } | undefined)?.next ?? null;
    }
    return records;
  }

  return { get, all };
}

function invoicesIfTheTokenMayReadThem(harvest: ReturnType<typeof harvestRequests>) {
  return harvest.all<HarvestInvoice>(`/invoices?${perPage}`, "invoices").catch((error: unknown) => {
    if (error instanceof HarvestCredentialsRefused) return null;
    throw error;
  });
}

export function harvestAccount(fetchImplementation: typeof fetch = fetch, baseUrl = officialApi): FetchHarvest {
  return async (credentials): Promise<ImportData> => {
    const harvest = harvestRequests(fetchImplementation, baseUrl, credentials);
    const me = (await harvest.get(`${baseUrl}/users/me`)) as { id: number };
    const clients = await harvest.all<HarvestClient>(`/clients?${perPage}`, "clients");
    const projects = await harvest.all<HarvestProject>(`/projects?${perPage}`, "projects");
    const tasks = await harvest.all<HarvestTask>(`/tasks?${perPage}`, "tasks");
    const timeEntries = await harvest.all<HarvestTimeEntry>(`/time_entries?${perPage}&user_id=${me.id}`, "time_entries");
    const invoices = await invoicesIfTheTokenMayReadThem(harvest);
    const clientCurrencyOf = new Map(clients.map((client) => [client.id, client.currency]));
    const projectCurrencyOf = new Map(projects.map((project) => [project.id, project.client.currency ?? clientCurrencyOf.get(project.client.id)]));
    return {
      clients: clients.map(({ id, name, currency }) => ({ sourceId: String(id), name, currency })),
      projects: projects.map(({ id, name, client, hourly_rate }) => ({
        sourceId: String(id),
        clientSourceId: String(client.id),
        name,
        hourlyRate: hourly_rate === null ? null : amountIn(projectCurrencyOf.get(id)!, hourly_rate),
      })),
      tasks: tasks.map(({ id, name, billable_by_default }) => ({ sourceId: String(id), name, billable: billable_by_default })),
      timeEntries: timeEntries
        .map((entry) => ({ entry, minutes: Math.round(entry.hours * 60), currency: projectCurrencyOf.get(entry.project.id) }))
        .filter(({ entry, minutes, currency }) => !entry.is_running && minutes >= 1 && minutes <= longestDayInMinutes && currency !== undefined)
        .map(({ entry, minutes, currency }) => ({
          sourceId: String(entry.id),
          projectSourceId: String(entry.project.id),
          taskSourceId: entry.task ? String(entry.task.id) : null,
          date: entry.spent_date,
          minutes,
          note: entry.notes,
          hourlyRate: amountIn(currency!, entry.billable && entry.billable_rate !== null ? entry.billable_rate : 0),
          ...invoicedOf(entry),
        })),
      invoiceNumbers: invoiceNumbersOf(invoices, timeEntries),
    };
  };
}

export function harvestAccountFrom(environment: Readonly<Record<string, string | undefined>>, fetchImplementation: typeof fetch = fetch) {
  return harvestAccount(fetchImplementation, environment.HARVEST_URL?.trim() || undefined);
}
