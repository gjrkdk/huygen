import { defaultSignUpPolicy, signUpPolicies, type SignUpPolicy } from "@huygen/domain";

function isSignUpPolicy(value: string): value is SignUpPolicy {
  return (signUpPolicies as readonly string[]).includes(value);
}

export function signUpPolicyFrom(environment: Readonly<Record<string, string | undefined>>): SignUpPolicy {
  const policy = environment.SIGN_UP?.trim();
  if (!policy) return defaultSignUpPolicy;
  if (!isSignUpPolicy(policy)) {
    throw new Error(
      `SIGN_UP is "${policy}"; leave it out, or set it to "first" to let only the first account sign up by itself, or to "open" to let anyone sign up.`,
    );
  }
  if (policy === "open" && !(environment.EMAIL_TRANSPORT?.trim() && environment.BETTER_AUTH_URL?.trim())) {
    throw new Error(
      'SIGN_UP is "open", which needs email: every new account confirms its address through a link. Set EMAIL_TRANSPORT to "smtp" with SMTP_HOST and EMAIL_FROM, and BETTER_AUTH_URL to the address of this server.',
    );
  }
  return policy;
}

export const defaultSignUpAttemptsPerHour = 5;

export function signUpAttemptsFrom(environment: Readonly<Record<string, string | undefined>>): number {
  const value = environment.SIGN_UP_ATTEMPTS_PER_HOUR?.trim();
  if (!value) return defaultSignUpAttemptsPerHour;
  const attempts = Number(value);
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new Error(`SIGN_UP_ATTEMPTS_PER_HOUR is "${value}"; leave it out for ${defaultSignUpAttemptsPerHour}, or set it to a whole number of 1 or more.`);
  }
  return attempts;
}
