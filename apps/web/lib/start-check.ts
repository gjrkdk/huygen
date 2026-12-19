import { googleSignInFrom, hostedFrom, signUpAttemptsFrom, signUpPolicyFrom, stripeConfigurationFrom } from "@huygen/api";

try {
  signUpPolicyFrom(process.env);
  signUpAttemptsFrom(process.env);
  hostedFrom(process.env);
  stripeConfigurationFrom(process.env);
  googleSignInFrom(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
