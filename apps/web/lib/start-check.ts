import { signUpPolicyFrom } from "@huygen/api";

try {
  signUpPolicyFrom(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
