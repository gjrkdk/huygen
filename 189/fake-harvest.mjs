import { createServer } from "node:http";
import { appendFileSync, writeFileSync } from "node:fs";
const port = Number(process.argv[2]);
const log = process.argv[3];
writeFileSync(log, "");
const start = Date.now();
let throttled = false;
const roles = { "admin-token": ["administrator"], "member-token": ["member"] };
const me = { id: 7, first_name: "Robin", last_name: "Tester", default_hourly_rate: 70 };
const colleague = { id: 8, first_name: "Casey", last_name: "Colleague", default_hourly_rate: 90 };
const clients = [{ id: 11, name: "Acme", currency: "EUR" }, { id: 12, name: "Globex", currency: "USD", is_active: false }];
const proj = (id, name, client, o) => ({ id, name, client: { id: client, currency: clients.find(c=>c.id===client).currency }, is_active: true, is_billable: true, is_fixed_fee: false, bill_by: "Project", hourly_rate: null, ...o });
const projects = [
  proj(21, "Website", 11, { hourly_rate: 95.5 }),
  proj(22, "Mobile app", 11, { bill_by: "Tasks" }),
  proj(23, "Retainer", 12, { bill_by: "People" }),
  proj(24, "Fixed price build", 11, { is_fixed_fee: true, bill_by: "none" }),
  proj(25, "No rate project", 11, { bill_by: "Project", hourly_rate: null }),
  proj(26, "Internal", 11, { is_billable: false, bill_by: "none" }),
  proj(27, "Old archived project", 12, { hourly_rate: 60, is_active: false }),
];
const tasks = [{ id: 31, name: "Design", billable_by_default: true }, { id: 32, name: "Meetings", billable_by_default: true }, { id: 33, name: "Admin", billable_by_default: false }];
const ta = (p, t, billable, rate) => ({ project: { id: p }, task: { id: t }, billable, hourly_rate: rate });
const taskAssignments = [ta(21,31,true,null), ta(21,32,false,null), ta(22,31,true,100), ta(22,32,true,80), ta(23,31,true,null), ta(24,31,true,null), ta(25,31,true,null), ta(26,31,false,null), ta(26,33,false,null), ta(27,31,true,null)];
const userAssignments = [
  { project: { id: 23 }, user: { id: 7 }, use_default_rates: false, hourly_rate: 130 },
  { project: { id: 23 }, user: { id: 8 }, use_default_rates: true, hourly_rate: null },
];
const te = (id, user, date, p, t, hours, notes, billable, rate, running=false) => ({ id, spent_date: date, user: { id: user }, client: { id: projects.find(x=>x.id===p).client.id, name: clients.find(c=>c.id===projects.find(x=>x.id===p).client.id).name, currency: clients.find(c=>c.id===projects.find(x=>x.id===p).client.id).currency }, project: { id: p, name: projects.find(x=>x.id===p).name }, task: { id: t, name: tasks.find(x=>x.id===t).name }, hours, notes, is_running: running, billable, billable_rate: rate });
const entries = [
  te(101,7,"2026-11-02",21,31,2,"Homepage design",true,95.5),
  te(102,7,"2026-11-03",21,32,0.5,"Internal sync",false,null),
  te(103,7,"2026-11-03",22,31,1.5,"App screens",true,100),
  te(104,7,"2026-11-04",22,32,0.25,"Planning call",true,80),
  te(105,7,"2026-11-05",23,31,3,"Retainer work",true,130),
  te(106,7,"2026-11-06",24,31,4,"Fixed fee build work",true,null),
  te(107,7,"2026-11-09",25,31,1,"Work without rate",true,null),
  te(108,7,"2026-11-10",26,33,1,"Admin chores",false,null),
  te(109,7,"2026-11-11",27,31,2,"Old project work",true,60),
  te(110,7,"2026-11-12",21,31,0.1,"Still running",true,95.5,true),
  te(111,8,"2026-11-03",23,31,3,"Colleague retainer work",true,90),
];
function page(url, auth) {
  const u = new URL(url, "http://x");
  const route = u.pathname.replace("/harvest/v2", "");
  const one = (k, r) => ({ [k]: r, links: { next: null }, next_page: null });
  const isAdmin = auth === "admin-token";
  const adminOnly = ["/users","/clients","/projects","/tasks","/task_assignments","/user_assignments"];
  if (route === "/users/me") return { ...me, access_roles: roles[auth] };
  if (!isAdmin && adminOnly.includes(route)) return 403;
  if (route === "/users") return one("users", [me, colleague]);
  if (route === "/clients") return one("clients", clients);
  if (route === "/projects") return one("projects", projects);
  if (route === "/tasks") return one("tasks", tasks);
  if (route === "/task_assignments") return one("task_assignments", taskAssignments);
  if (route === "/user_assignments") return one("user_assignments", userAssignments);
  if (route === "/time_entries") {
    const uid = u.searchParams.get("user_id");
    return one("time_entries", uid ? entries.filter(e => String(e.user.id) === uid) : entries);
  }
  if (route === "/users/me/project_assignments") {
    return one("project_assignments", projects.filter(p => p.id !== 27 || true).map(p => ({
      project: { id: p.id, name: p.name }, client: { id: p.client.id, name: clients.find(c=>c.id===p.client.id).name, currency: p.client.currency },
      use_default_rates: p.id === 22 ? true : false, hourly_rate: p.id === 23 ? 130 : 88,
      task_assignments: taskAssignments.filter(a => a.project.id === p.id).map(a => ({ task: { id: a.task.id, name: tasks.find(t=>t.id===a.task.id).name }, billable: a.billable, hourly_rate: a.hourly_rate })),
    })));
  }
  return 404;
}
createServer((req, res) => {
  const auth = (req.headers.authorization ?? "").replace("Bearer ", "");
  const t = ((Date.now() - start) / 1000).toFixed(2);
  const send = (code, body, headers = {}) => { appendFileSync(log, `${t}s ${req.method} ${req.url} token=${auth.replace(/-token$/, "")} -> ${code}\n`); res.writeHead(code, { "content-type": "application/json", ...headers }).end(body === undefined ? "" : JSON.stringify(body)); };
  if (!roles[auth] || req.headers["harvest-account-id"] !== "1000") return send(401, { error: "invalid_token" });
  if (auth === "admin-token" && req.url.includes("/time_entries") && !throttled) { throttled = true; return send(429, { error: "rate limit" }, { "retry-after": "4" }); }
  const r = page(req.url, auth);
  if (typeof r === "number") return send(r, { error: "no" });
  send(200, r);
}).listen(port);
