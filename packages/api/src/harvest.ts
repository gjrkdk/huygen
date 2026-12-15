import {
  HarvestCredentialsRefused,
  ImportSourceUnavailable,
  type FetchHarvest,
  type HarvestCredentials,
  type ImportData,
  type ImportedAmount,
  type ImportedBilling,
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
  bill_by: BillBy;
  hourly_rate: number | null;
}

type BillBy = "Project" | "Tasks" | "People" | "none";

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

interface Assignment {
  taskId: number;
  billable: boolean;
  hourlyRate: number | null;
}

interface AccountProject {
  sourceId: string;
  clientSourceId: string;
  name: string;
  currency: string | undefined;
  billing: ImportedBilling;
  hourlyRate: number | null;
  hourlyRateByPerson?: Map<string, number | null>;
  assignments: Assignment[];
}

interface Account {
  people: HarvestUser[];
  me: HarvestUser;
  billingSettingsHidden: boolean;
  clients: HarvestClient[];
  projects: AccountProject[];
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

function retryAfterOf(response: Response, now: Date) {
  const header = response.headers.get("retry-after")?.trim() ?? "";
  if (/^\d+$/.test(header)) return Number(header) * 1000;
  const date = Date.parse(header);
  if (!Number.isNaN(date)) return Math.max(0, date - now.getTime());
  return defaultRetryAfterSeconds * 1000;
}

const harvestUnavailable = () => new ImportSourceUnavailable("Harvest");

interface Pace {
  wait: Wait;
  now: () => Date;
}

function harvestRequests(fetchImplementation: typeof fetch, baseUrl: string, { wait, now }: Pace, { token, accountId }: HarvestCredentials) {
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
      await wait(retryAfterOf(response, now()));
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

function invoicesIfTheTokenMayReadThem(harvest: Harvest) {
  return harvest.all<HarvestInvoice>(`/invoices?${perPage}`, "invoices").catch((error: unknown) => {
    if (error instanceof HarvestCredentialsRefused) return null;
    throw error;
  });
}

function withRate(hourlyRate: number | null, assignments: Assignment[]): ImportedBilling {
  return hourlyRate !== null || assignments.some((assignment) => assignment.hourlyRate !== null) ? "hourly" : "without_rate";
}

function billingOf(project: HarvestProject, assignments: Assignment[]): { billing: ImportedBilling; hourlyRate: number | null } {
  if (!project.is_billable) return { billing: "hourly", hourlyRate: null };
  if (project.is_fixed_fee) return { billing: "fixed_fee", hourlyRate: null };
  if (project.bill_by === "Project") return { billing: withRate(project.hourly_rate, []), hourlyRate: project.hourly_rate };
  if (project.bill_by === "Tasks") return { billing: withRate(null, assignments), hourlyRate: null };
  if (project.bill_by === "People") return { billing: "hourly", hourlyRate: null };
  return { billing: "without_rate", hourlyRate: null };
}

function taskRateOn(billBy: BillBy, billable: boolean, hourlyRate: number | null) {
  return billBy === "Tasks" && billable ? hourlyRate : null;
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
    billingSettingsHidden: false,
    clients,
    tasks,
    timeEntries,
    projects: projects.map((project): AccountProject => {
      const assignments = taskAssignments
        .filter((assignment) => assignment.project.id === project.id)
        .map((assignment) => {
          const billable = project.is_billable && assignment.billable;
          return { taskId: assignment.task.id, billable, hourlyRate: taskRateOn(project.bill_by, billable, assignment.hourly_rate) };
        });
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
        currency: project.client.currency ?? clientCurrencyOf.get(project.client.id),
        billing,
        hourlyRate,
        ...(hourlyRateByPerson && { hourlyRateByPerson }),
        assignments,
      };
    }),
  };
}

function memberProject(
  project: { id: number; name: string },
  client: { id: number },
  clients: Map<number, HarvestClient>,
  hourlyRate: number | null,
  assignments: Assignment[],
): AccountProject {
  return {
    sourceId: String(project.id),
    clientSourceId: String(client.id),
    name: project.name,
    currency: clients.get(client.id)?.currency,
    billing: withRate(hourlyRate, assignments),
    hourlyRate,
    assignments,
  };
}

async function memberAccount(harvest: Harvest, me: HarvestUser): Promise<Account> {
  const assigned = await harvest.all<HarvestProjectAssignment>(`/users/me/project_assignments?${perPage}`, "project_assignments");
  const timeEntries = await harvest.all<HarvestTimeEntry>(`/time_entries?${perPage}&user_id=${me.id}`, "time_entries");
  const clients = new Map<number, HarvestClient>();
  for (const { client } of [...assigned, ...timeEntries]) {
    if (client?.name !== undefined && client.currency !== undefined && !clients.has(client.id)) {
      clients.set(client.id, { id: client.id, name: client.name, currency: client.currency });
    }
  }

  const projects = assigned.map((assignment) =>
    memberProject(
      assignment.project,
      assignment.client,
      clients,
      assignment.use_default_rates ? (me.default_hourly_rate ?? null) : assignment.hourly_rate,
      assignment.task_assignments.map(({ task, billable, hourly_rate }) => ({ taskId: task.id, billable, hourlyRate: billable ? hourly_rate : null })),
    ),
  );
  for (const { project, client } of timeEntries) {
    if (!client || project.name === undefined || projects.some(({ sourceId }) => sourceId === String(project.id))) continue;
    projects.push(memberProject({ id: project.id, name: project.name }, client, clients, null, []));
  }

  const tasks = new Map<number, HarvestTask>();
  const tasksSeen = [
    ...assigned.flatMap(({ task_assignments }) => task_assignments),
    ...timeEntries.map(({ task, billable }) => ({ task, billable })),
  ];
  for (const { task, billable } of tasksSeen) {
    if (task?.name !== undefined && !tasks.has(task.id)) tasks.set(task.id, { id: task.id, name: task.name, billable_by_default: billable });
  }

  return { people: [me], me, billingSettingsHidden: true, clients: [...clients.values()], projects, tasks: [...tasks.values()], timeEntries };
}

function taskSourceIdOf(taskId: number, billable: boolean) {
  return billable ? String(taskId) : `${taskId}${nonBillable}`;
}

function billableSidesOfTasks(account: Account) {
  const sides = new Map<number, Set<boolean>>();
  const addSide = (taskId: number, billable: boolean) => sides.set(taskId, (sides.get(taskId) ?? new Set()).add(billable));
  for (const { assignments } of account.projects) for (const { taskId, billable } of assignments) addSide(taskId, billable);
  for (const { task, billable } of account.timeEntries) if (task) addSide(task.id, billable);
  return sides;
}

function tasksOf(account: Account): ImportedTask[] {
  const sidesOf = billableSidesOfTasks(account);
  return account.tasks.flatMap(({ id, name, billable_by_default }) => {
    const sides = sidesOf.get(id) ?? new Set([billable_by_default]);
    const isSplit = sides.size === 2;
    return [true, false]
      .filter((billable) => sides.has(billable))
      .map((billable) => ({
        sourceId: taskSourceIdOf(id, billable),
        name: isSplit && !billable ? `${name} (non-billable)` : name,
        billable,
      }));
  });
}

type ProjectWithCurrency = AccountProject & { currency: string };

function hasCurrency(project: AccountProject | undefined): project is ProjectWithCurrency {
  return project?.currency !== undefined;
}

function importDataOf(account: Account, invoices: HarvestInvoice[] | null): ImportData {
  const projects = account.projects.filter(hasCurrency);
  const projectOf = new Map(projects.map((project) => [project.sourceId, project]));
  const entries = account.timeEntries.flatMap((entry) => {
    const project = projectOf.get(String(entry.project.id));
    return project ? [{ entry, minutes: Math.round(entry.hours * 60), project }] : [];
  });

  return {
    people: account.people.map((person) => ({ sourceId: String(person.id), name: nameOf(person) })),
    person: String(account.me.id),
    billingSettingsHidden: account.billingSettingsHidden,
    clients: account.clients.map(({ id, name, currency }) => ({ sourceId: String(id), name, currency })),
    projects: projects.map(({ sourceId, clientSourceId, name, currency, billing, hourlyRate, hourlyRateByPerson, assignments }) => ({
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
        projectSourceId: project.sourceId,
        taskSourceId: entry.task ? taskSourceIdOf(entry.task.id, entry.billable) : null,
        personSourceId: String(entry.user.id),
        date: entry.spent_date,
        minutes,
        note: entry.notes,
        hourlyRate: amountIn(project.currency, entry.billable && entry.billable_rate !== null ? entry.billable_rate : 0),
        ...invoicedOf(entry),
      })),
    runningTimers: entries
      .filter(({ entry }) => entry.is_running)
      .map(({ entry, project }) => ({ projectSourceId: project.sourceId, personSourceId: String(entry.user.id) })),
    invoiceNumbers: invoiceNumbersOf(invoices, account.timeEntries),
  };
}

export function harvestAccount(
  fetchImplementation: typeof fetch = fetch,
  baseUrl = officialApi,
  wait: Wait = waitFor,
  now: () => Date = () => new Date(),
): FetchHarvest {
  return async (credentials): Promise<ImportData> => {
    const harvest = harvestRequests(fetchImplementation, baseUrl, { wait, now }, credentials);
    const me = (await harvest.get(`${baseUrl}/users/me`)) as unknown as HarvestUser;
    const isAdmin = me.access_roles?.includes("administrator") ?? false;
    const account = isAdmin ? await adminAccount(harvest, me) : await memberAccount(harvest, me);
    return importDataOf(account, await invoicesIfTheTokenMayReadThem(harvest));
  };
}

export function harvestAccountFrom(environment: Readonly<Record<string, string | undefined>>, fetchImplementation: typeof fetch = fetch) {
  return harvestAccount(fetchImplementation, environment.HARVEST_URL?.trim() || undefined);
}
