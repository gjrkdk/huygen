import { migrate } from "./migrate";

const howToSet = {
  BETTER_AUTH_SECRET: "Put the output of `openssl rand -base64 32` in .env as BETTER_AUTH_SECRET.",
  DATABASE_URL: "Set it to the Postgres URL, for example postgres://user:password@host:5432/huygen; compose.yaml sets it itself.",
} as const;

const requiredVariables = Object.keys(howToSet) as (keyof typeof howToSet)[];
const signUpValues = ["first", "open"];

export async function prepareToServe(environment: Record<string, string | undefined>) {
  const missing = requiredVariables.filter((name) => !environment[name]?.trim());
  if (missing.length > 0) {
    const verb = missing.length === 1 ? "is" : "are";
    throw new Error(`${missing.join(" and ")} ${verb} not set. ${missing.map((name) => howToSet[name]).join(" ")}`);
  }
  const signUp = environment.SIGN_UP?.trim();
  if (signUp && !signUpValues.includes(signUp)) {
    throw new Error(
      `SIGN_UP is "${signUp}"; leave it out, or set it to "first" to let only the first account sign up by itself, or to "open" to let anyone sign up.`,
    );
  }
  if (signUp === "open" && !(environment.EMAIL_TRANSPORT?.trim() && environment.BETTER_AUTH_URL?.trim())) {
    throw new Error(
      'SIGN_UP is "open", which needs email: every new account confirms its address through a link. Set EMAIL_TRANSPORT to "smtp" with SMTP_HOST and EMAIL_FROM, and BETTER_AUTH_URL to the address of this server.',
    );
  }
  try {
    await migrate(environment.DATABASE_URL as string);
  } catch (error) {
    throw new Error(`The database could not be brought up to date: ${reasonOf(error as Error)}`, { cause: error });
  }
}

function reasonOf(error: Error): string {
  return error.cause instanceof Error ? reasonOf(error.cause) : error.message;
}
