import {
  HarvestCredentialsRefused,
  ImportSourceUnavailable,
  type FetchHarvest,
  type HarvestCredentials,
  type ImportData,
  type ImportedAmount,
  type ImportedBilling,
  type ImportedProject,
  type ImportedTask,
} from "@huygen/domain";
import { decimalsOf } from "@huygen/domain/currency";

const officialApi = "https://api.harvestapp.com/v2";
const timeoutMilliseconds = 30_000;
const perPage = "per_page=2000";
const userAgent = "Huygen (https://github.com/gjrkdk/huygen)";
const longestDayInMinutes = 24 * 60;
const throttledAttempts = 10;
const defaultRetryAfterSeconds = 15;
const nonBillable = ":non-billable";

interface HarvestUser {
  id: number;
  first_name: string;
  last_name?: string;
  access_roles?: string[];
  default_hourly_rate?: number | null;
}

interface HarvestClient {
  id: number;
  name: string;
  currency: string;
}

interface HarvestProject {
  id: number;
  name: string;
  client: { id: number; currency?: string };
  is_billable: boolean;
  is_fixed_fee: boolean;
  bill_by: string;
  hourly_rate: number | null;
}

interface HarvestTask {
  id: number;
  name: string;
  billable_by_default: boolean;
}

interface HarvestTaskAssignment {
  project: { id: number };
  task: { id: number; name?: string };
  billable: boolean;
  hourly_rate: number | null;
}

interface HarvestUserAssignment {
  project: { id: number };
  user: { id: number };
  use_default_rates: boolean;
  hourly_rate: number | null;
}

interface HarvestProjectAssignment {
  project: { id: number; name: string };
  client: { id: number; name: string; currency?: string };
  use_default_rates: boolean;
  hourly_rate: number | null;
  task_assignments: { task: { id: number; name: string }; billable: boolean; hourly_rate: number | null }[];
}

interface HarvestTimeEntry {
  id: number;
  spent_date: string;
  user: { id: number };
  client?: { id: number; name?: string; currency?: string };
  project: { id: number; name?: string };
  task: { id: number; name?: string } | null;
  hours: number;
  notes: string | null;
  is_running: boolean;
  billable: boolean;
  billable_rate: number | null;
}

interface Assignment {
  taskId: number;
  billable: boolean;
  hourlyRate: number | null;
}

interface Account {
  people: HarvestUser[];
  me: HarvestUser;
  clients: HarvestClient[];
  projects: (Omit<ImportedProject, "hourlyRate" | "hourlyRateByPerson" | "tasks" | "billing"> & {
    currency: string;
    billing: ImportedBilling;
    hourlyRate: number | null;
    hourlyRateByPerson?: Map<string, number | null>;
    assignments: Assignment[];
  })[];
  tasks: HarvestTask[];
  timeEntries: HarvestTimeEntry[];
}

export type Wait = (milliseconds: number) => Promise<void>;

const waitFor: Wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function amountIn(currency: string, amount: number): ImportedAmount {
  return { amount: Math.round(amount * 10 ** decimalsOf(currency)), currency };
}

function optionalAmountIn(currency: string, amount: number | null | undefined) {
  return amount === null || amount === undefined ? null : amountIn(currency, amount);
}

function nameOf({ first_name, last_name }: HarvestUser) {
  return `${first_name} ${last_name ?? ""}`.trim();
}

function retryAfterOf(response: Response) {
  const seconds = Number(response.headers.get("retry-after"));
  return (Number.isFinite(seconds) && seconds >= 0 ? seconds : defaultRetryAfterSeconds) * 1000;
}

const harvestUnavailable = () => new ImportSourceUnavailable("Harvest");

function harvestRequests(fetchImplementation: typeof fetch, baseUrl: string, wait: Wait, { token, accountId }: HarvestCredentials) {
  async function request(url: string) {
    return fetchImplementation(url, {
      headers: { authorization: `Bearer ${token}`, "harvest-account-id": accountId, "user-agent": userAgent },
      signal: AbortSignal.timeout(timeoutMilliseconds),
    }).catch(() => {
      throw harvestUnavailable();
    });
  }

  async function get(url: string) {
    if (!url.startsWith(`${baseUrl}/`)) throw harvestUnavailable();
    let response = await request(url);
    for (let attempt = 1; response.status === 429; attempt++) {
      if (attempt >= throttledAttempts) throw harvestUnavailable();
      await wait(retryAfterOf(response));
      response = await request(url);
    }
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

type Harvest = ReturnType<typeof harvestRequests>;

function billingOf(project: HarvestProject, assignments: Assignment[]): { billing: ImportedBilling; hourlyRate: number | null } {
  if (!project.is_billable) return { billing: "hourly", hourlyRate: null };
  if (project.is_fixed_fee) return { billing: "fixed_fee", hourlyRate: null };
  if (project.bill_by === "Project") return { billing: project.hourly_rate === null ? "without_rate" : "hourly", hourlyRate: project.hourly_rate };
  if (project.bill_by === "Tasks") return { billing: assignments.some(({ hourlyRate }) => hourlyRate !== null) ? "hourly" : "without_rate", hourlyRate: null };
  if (project.bill_by === "People") return { billing: "hourly", hourlyRate: null };
  return { billing: "without_rate", hourlyRate: null };
}

async function adminAccount(harvest: Harvest, me: HarvestUser): Promise<Account> {
  const people = await harvest.all<HarvestUser>(`/users?${perPage}`, "users");
  const clients = await harvest.all<HarvestClient>(`/clients?${perPage}`, "clients");
  const projects = await harvest.all<HarvestProject>(`/projects?${perPage}`, "projects");
  const tasks = await harvest.all<HarvestTask>(`/tasks?${perPage}`, "tasks");
  const taskAssignments = await harvest.all<HarvestTaskAssignment>(`/task_assignments?${perPage}`, "task_assignments");
  const userAssignments = await harvest.all<HarvestUserAssignment>(`/user_assignments?${perPage}`, "user_assignments");
  const timeEntries = await harvest.all<HarvestTimeEntry>(`/time_entries?${perPage}`, "time_entries");
  const clientCurrencyOf = new Map(clients.map((client) => [client.id, client.currency]));
  const defaultRateOf = new Map(people.map((person) => [person.id, person.default_hourly_rate ?? null]));

  return {
    people,
    me,
    clients,
    tasks,
    timeEntries,
    projects: projects.map((project) => {
      const assignments = taskAssignments
        .filter((assignment) => assignment.project.id === project.id)
        .map((assignment) => ({
          taskId: assignment.task.id,
          billable: project.is_billable && assignment.billable,
          hourlyRate: project.bill_by === "Tasks" ? assignment.hourly_rate : null,
        }));
      const { billing, hourlyRate } = billingOf(project, assignments);
      const hourlyRateByPerson =
        project.bill_by === "People" && billing === "hourly"
          ? new Map(
              userAssignments
                .filter((assignment) => assignment.project.id === project.id)
                .map((assignment) => [
                  String(assignment.user.id),
                  assignment.use_default_rates ? (defaultRateOf.get(assignment.user.id) ?? null) : assignment.hourly_rate,
                ]),
            )
          : undefined;
      return {
        sourceId: String(project.id),
        clientSourceId: String(project.client.id),
        name: project.name,
        currency: project.client.currency ?? clientCurrencyOf.get(project.client.id) ?? "",
        billing,
        hourlyRate,
        ...(hourlyRateByPerson && { hourlyRateByPerson }),
        assignments,
      };
    }),
  };
}

async function memberAccount(harvest: Harvest, me: HarvestUser): Promise<Account> {
  const assigned = await harvest.all<HarvestProjectAssignment>(`/users/me/project_assignments?${perPage}`, "project_assignments");
  const timeEntries = await harvest.all<HarvestTimeEntry>(`/time_entries?${perPage}&user_id=${me.id}`, "time_entries");
  const clients = new Map<number, HarvestClient>();
  const addClient = (client: { id: number; name?: string; currency?: string } | undefined) => {
    if (client?.name !== undefined && client.currency !== undefined && !clients.has(client.id)) {
      clients.set(client.id, { id: client.id, name: client.name, currency: client.currency });
    }
  };
  for (const { client } of assigned) addClient(client);
  for (const { client } of timeEntries) addClient(client);

  const projects: Account["projects"] = assigned.map((assignment) => ({
    sourceId: String(assignment.project.id),
    clientSourceId: String(assignment.client.id),
    name: assignment.project.name,
    currency: clients.get(assignment.client.id)?.currency ?? "",
    billing: "hourly",
    hourlyRate: assignment.use_default_rates ? (me.default_hourly_rate ?? null) : assignment.hourly_rate,
    assignments: assignment.task_assignments.map(({ task, billable }) => ({ taskId: task.id, billable, hourlyRate: null })),
  }));
  for (const { project, client } of timeEntries) {
    if (!client || project.name === undefined || projects.some(({ sourceId }) => sourceId === String(project.id))) continue;
    projects.push({
      sourceId: String(project.id),
      clientSourceId: String(client.id),
      name: project.name,
      currency: clients.get(client.id)?.currency ?? "",
      billing: "hourly",
      hourlyRate: null,
      assignments: [],
    });
  }

  const tasks = new Map<number, HarvestTask>();
  const addTask = (task: { id: number; name?: string } | null, billable: boolean) => {
    if (task?.name !== undefined && !tasks.has(task.id)) tasks.set(task.id, { id: task.id, name: task.name, billable_by_default: billable });
  };
  for (const { task_assignments } of assigned) for (const { task, billable } of task_assignments) addTask(task, billable);
  for (const { task, billable } of timeEntries) addTask(task, billable);

  return { people: [me], me, clients: [...clients.values()], projects, tasks: [...tasks.values()], timeEntries };
}

function taskSourceIdOf(taskId: number, billable: boolean) {
  return billable ? String(taskId) : `${taskId}${nonBillable}`;
}

function tasksOf(account: Account): ImportedTask[] {
  const billabilities = new Map<number, Set<boolean>>();
  const used = (taskId: number, billable: boolean) => billabilities.set(taskId, (billabilities.get(taskId) ?? new Set()).add(billable));
  for (const { assignments } of account.projects) for (const { taskId, billable } of assignments) used(taskId, billable);
  for (const { task, billable } of account.timeEntries) if (task) used(task.id, billable);

  return account.tasks.flatMap(({ id, name, billable_by_default }) => {
    const sides = billabilities.get(id) ?? new Set([billable_by_default]);
    return [true, false]
      .filter((billable) => sides.has(billable))
      .map((billable) => ({
        sourceId: taskSourceIdOf(id, billable),
        name: !billable && sides.size === 2 ? `${name} (non-billable)` : name,
        billable,
      }));
  });
}

function importDataOf(account: Account): ImportData {
  const projectOf = new Map(account.projects.map((project) => [project.sourceId, project]));
  const entries = account.timeEntries
    .map((entry) => ({ entry, minutes: Math.round(entry.hours * 60), project: projectOf.get(String(entry.project.id)) }))
    .filter(({ project }) => project !== undefined && project.currency !== "");

  return {
    people: account.people.map((person) => ({ sourceId: String(person.id), name: nameOf(person) })),
    person: String(account.me.id),
    clients: account.clients.map(({ id, name, currency }) => ({ sourceId: String(id), name, currency })),
    projects: account.projects
      .filter(({ currency }) => currency !== "")
      .map(({ sourceId, clientSourceId, name, currency, billing, hourlyRate, hourlyRateByPerson, assignments }) => ({
        sourceId,
        clientSourceId,
        name,
        billing,
        hourlyRate: optionalAmountIn(currency, hourlyRate),
        ...(hourlyRateByPerson && {
          hourlyRateByPerson: Object.fromEntries([...hourlyRateByPerson].map(([person, rate]) => [person, optionalAmountIn(currency, rate)])),
        }),
        tasks: assignments.map(({ taskId, billable, hourlyRate: taskRate }) => ({
          taskSourceId: taskSourceIdOf(taskId, billable),
          hourlyRate: optionalAmountIn(currency, taskRate),
        })),
      })),
    tasks: tasksOf(account),
    timeEntries: entries
      .filter(({ entry, minutes }) => !entry.is_running && minutes >= 1 && minutes <= longestDayInMinutes)
      .map(({ entry, minutes, project }) => ({
        sourceId: String(entry.id),
        projectSourceId: project!.sourceId,
        taskSourceId: entry.task ? taskSourceIdOf(entry.task.id, entry.billable) : null,
        personSourceId: String(entry.user.id),
        date: entry.spent_date,
        minutes,
        note: entry.notes,
        hourlyRate: amountIn(project!.currency, entry.billable && entry.billable_rate !== null ? entry.billable_rate : 0),
      })),
    runningTimers: entries
      .filter(({ entry }) => entry.is_running)
      .map(({ entry, project }) => ({ projectSourceId: project!.sourceId, personSourceId: String(entry.user.id) })),
  };
}

export function harvestAccount(fetchImplementation: typeof fetch = fetch, baseUrl = officialApi, wait: Wait = waitFor): FetchHarvest {
  return async (credentials): Promise<ImportData> => {
    const harvest = harvestRequests(fetchImplementation, baseUrl, wait, credentials);
    const me = (await harvest.get(`${baseUrl}/users/me`)) as unknown as HarvestUser;
    const isAdmin = me.access_roles?.includes("administrator") ?? false;
    return importDataOf(isAdmin ? await adminAccount(harvest, me) : await memberAccount(harvest, me));
  };
}

export function harvestAccountFrom(environment: Readonly<Record<string, string | undefined>>, fetchImplementation: typeof fetch = fetch) {
  return harvestAccount(fetchImplementation, environment.HARVEST_URL?.trim() || undefined);
}
