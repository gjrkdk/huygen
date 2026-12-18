import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startTemporaryPostgres, type RunningPostgres } from "../src/postgres";
import { prepareToServe } from "../src/prepare-to-serve";

const secret = "a-secret-for-the-start-checks-that-is-long-enough";

describe("start checks", () => {
  it("names both variables when neither is set", async () => {
    await expect(prepareToServe({})).rejects.toThrow("BETTER_AUTH_SECRET and DATABASE_URL are not set");
  });

  it("names the secret when only the database is set", async () => {
    await expect(prepareToServe({ DATABASE_URL: "postgres://localhost/huygen" })).rejects.toThrow("BETTER_AUTH_SECRET is not set");
  });

  it("names the database when only the secret is set", async () => {
    await expect(prepareToServe({ BETTER_AUTH_SECRET: secret })).rejects.toThrow("DATABASE_URL is not set");
  });

  it("treats a blank value as not set", async () => {
    await expect(prepareToServe({ BETTER_AUTH_SECRET: "  ", DATABASE_URL: "postgres://localhost/huygen" })).rejects.toThrow("BETTER_AUTH_SECRET is not set");
  });

  it("says how to make and set the secret", async () => {
    await expect(prepareToServe({ DATABASE_URL: "postgres://localhost/huygen" })).rejects.toThrow(
      "BETTER_AUTH_SECRET is not set. Put the output of `openssl rand -base64 32` in .env as BETTER_AUTH_SECRET.",
    );
  });

  it("says how to set the database url", async () => {
    await expect(prepareToServe({ BETTER_AUTH_SECRET: secret })).rejects.toThrow(
      "DATABASE_URL is not set. Set it to the Postgres URL, for example postgres://user:password@host:5432/huygen; compose.yaml sets it itself.",
    );
  });

  it("stops on an unknown SIGN_UP before touching the database", async () => {
    await expect(
      prepareToServe({ BETTER_AUTH_SECRET: secret, DATABASE_URL: "postgres://nobody@127.0.0.1:1/none", SIGN_UP: "closed" }),
    ).rejects.toThrow('SIGN_UP is "closed"; leave it out, or set it to "first" to let only the first account sign up by itself, or to "open" to let anyone sign up.');
  });

  it("stops on SIGN_UP=open without an email transport before touching the database, saying how to set it", async () => {
    await expect(
      prepareToServe({ BETTER_AUTH_SECRET: secret, DATABASE_URL: "postgres://nobody@127.0.0.1:1/none", SIGN_UP: "open" }),
    ).rejects.toThrow(
      'SIGN_UP is "open", which needs email: every new account confirms its address through a link. Set EMAIL_TRANSPORT to "smtp" with SMTP_HOST and EMAIL_FROM, and BETTER_AUTH_URL to the address of this server.',
    );
  });

  it("accepts first, open with email and a blank SIGN_UP past the variable checks", async () => {
    const email = { EMAIL_TRANSPORT: "smtp", BETTER_AUTH_URL: "https://huygen.example" };
    for (const signUp of ["first", "open", " "]) {
      await expect(
        prepareToServe({ BETTER_AUTH_SECRET: secret, DATABASE_URL: "postgres://nobody@127.0.0.1:1/none", SIGN_UP: signUp, ...email }),
      ).rejects.toThrow("The database could not be brought up to date");
    }
  });
});

describe("migrations on start", () => {
  let server: RunningPostgres;
  let sql: postgres.Sql;

  beforeEach(async () => {
    server = await startTemporaryPostgres();
    sql = postgres(server.url, { max: 1, onnotice: () => {} });
  });

  afterEach(async () => {
    await sql.end();
    await server.stop();
  });

  it("applies every migration once over two starts", async () => {
    const environment = { BETTER_AUTH_SECRET: secret, DATABASE_URL: server.url };

    await prepareToServe(environment);
    await prepareToServe(environment);

    const journal = JSON.parse(await readFile(new URL("../migrations/meta/_journal.json", import.meta.url), "utf8"));
    const [applied] = await sql<{ count: number }[]>`select count(*)::int as count from drizzle.__drizzle_migrations`;
    expect(applied?.count).toBe(journal.entries.length);
  });

  it("stops when a migration fails", async () => {
    await sql`create table users (id int)`;

    await expect(prepareToServe({ BETTER_AUTH_SECRET: secret, DATABASE_URL: server.url })).rejects.toThrow(
      'The database could not be brought up to date: relation "users" already exists',
    );
  });
});
