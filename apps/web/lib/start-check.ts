import { hostedFrom, signUpPolicyFrom } from "@huygen/api";

try {
  signUpPolicyFrom(process.env);
  hostedFrom(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
