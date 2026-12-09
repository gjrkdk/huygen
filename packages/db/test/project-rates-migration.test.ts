import { expect, it } from "vitest";
import { migrationsFolder, migrationsThrough, temporaryPostgres } from "./migrations";

const database = temporaryPostgres();

it("gives every existing project its rate as first rate, from its creation date in UTC, and drops the old columns", async () => {
  await database.migrateWith(await migrationsThrough("0011_timer"));
  await database.sql`alter database postgres set timezone to 'Europe/Amsterdam'`;
  const [workspace] = await database.sql`insert into workspaces default values returning id`;
  const [client] = await database.sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspace!.id}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const projects = await database.sql`
    insert into projects (workspace_id, client_id, name, hourly_rate_amount, hourly_rate_currency, created_at)
    values
      (${workspace!.id}, ${client!.id}, 'Website', 9550, 'EUR', '2026-03-14 10:00:00+00'),
      (${workspace!.id}, ${client!.id}, 'Late evening', 12000, 'EUR', '2026-11-30 23:30:00+00'),
      (${workspace!.id}, ${client!.id}, 'Free', 0, 'EUR', '2026-12-01 00:00:00+00')
    returning id, name`;

  await database.migrateWith(migrationsFolder);

  const rates = await database.sql`
    select p.name, r.workspace_id, r.hourly_rate_amount, r.hourly_rate_currency, r.starts_on::text as starts_on
    from project_rates r join projects p on p.workspace_id = r.workspace_id and p.id = r.project_id
    order by p.name`;
  expect(rates).toHaveLength(projects.length);
  expect(rates.map((rate) => ({ ...rate }))).toEqual([
    { name: "Free", workspace_id: workspace!.id, hourly_rate_amount: 0, hourly_rate_currency: "EUR", starts_on: "2026-12-01" },
    { name: "Late evening", workspace_id: workspace!.id, hourly_rate_amount: 12000, hourly_rate_currency: "EUR", starts_on: "2026-11-30" },
    { name: "Website", workspace_id: workspace!.id, hourly_rate_amount: 9550, hourly_rate_currency: "EUR", starts_on: "2026-03-14" },
  ]);
  const oldColumns = await database.sql`
    select column_name from information_schema.columns
    where table_name = 'projects' and column_name like 'hourly_rate_%'`;
  expect(oldColumns).toEqual([]);
});
