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
  client: { id: number };
  project: { id: number };
  task: { id: number } | null;
  hours: number;
  notes: string | null;
  is_running: boolean;
  billable: boolean;
  billable_rate: number | null;
}

function minorUnits(amount: number, currency: string) {
  return Math.round(amount * 10 ** decimalsOf(currency));
}

function harvestRequests(fetchImplementation: typeof fetch, baseUrl: string, { token, accountId }: HarvestCredentials) {
  async function get(url: string) {
    if (!url.startsWith(`${baseUrl}/`)) throw new ImportSourceUnavailable("Harvest");
    const response = await fetchImplementation(url, {
      headers: { authorization: `Bearer ${token}`, "harvest-account-id": accountId, "user-agent": userAgent },
      signal: AbortSignal.timeout(timeoutMilliseconds),
    }).catch(() => {
      throw new ImportSourceUnavailable("Harvest");
    });
    if (response.status === 401 || response.status === 403) throw new HarvestCredentialsRefused();
    if (!response.ok) throw new ImportSourceUnavailable("Harvest");
    return (await response.json()) as Record<string, unknown>;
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

export function harvestAccount(fetchImplementation: typeof fetch = fetch, baseUrl = officialApi): FetchHarvest {
  return async (credentials): Promise<ImportData> => {
    const harvest = harvestRequests(fetchImplementation, baseUrl, credentials);
    const me = (await harvest.get(`${baseUrl}/users/me`)) as { id: number };
    const clients = await harvest.all<HarvestClient>(`/clients?${perPage}`, "clients");
    const projects = await harvest.all<HarvestProject>(`/projects?${perPage}`, "projects");
    const tasks = await harvest.all<HarvestTask>(`/tasks?${perPage}`, "tasks");
    const timeEntries = await harvest.all<HarvestTimeEntry>(`/time_entries?${perPage}&user_id=${me.id}`, "time_entries");
    const currencyOf = new Map(clients.map((client) => [client.id, client.currency]));
    return {
      clients: clients.map(({ id, name, currency }) => ({ sourceId: String(id), name, currency })),
      projects: projects.map(({ id, name, client, hourly_rate }) => ({
        sourceId: String(id),
        clientSourceId: String(client.id),
        name,
        hourlyRate: hourly_rate === null ? null : minorUnits(hourly_rate, client.currency ?? currencyOf.get(client.id) ?? "EUR"),
      })),
      tasks: tasks.map(({ id, name, billable_by_default }) => ({ sourceId: String(id), name, billable: billable_by_default })),
      timeEntries: timeEntries
        .map((entry) => ({ entry, minutes: Math.round(entry.hours * 60) }))
        .filter(({ entry, minutes }) => !entry.is_running && minutes >= 1 && minutes <= longestDayInMinutes)
        .map(({ entry, minutes }) => ({
          sourceId: String(entry.id),
          projectSourceId: String(entry.project.id),
          taskSourceId: entry.task ? String(entry.task.id) : null,
          date: entry.spent_date,
          minutes,
          note: entry.notes,
          hourlyRate:
            entry.billable && entry.billable_rate !== null ? minorUnits(entry.billable_rate, currencyOf.get(entry.client.id) ?? "EUR") : 0,
        })),
    };
  };
}

export function harvestAccountFrom(environment: Readonly<Record<string, string | undefined>>, fetchImplementation: typeof fetch = fetch) {
  return harvestAccount(fetchImplementation, environment.HARVEST_URL?.trim() || undefined);
}
