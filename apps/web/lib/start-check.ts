import { hostedFrom, signUpAttemptsFrom, signUpPolicyFrom } from "@huygen/api";

try {
  signUpPolicyFrom(process.env);
  signUpAttemptsFrom(process.env);
  hostedFrom(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
