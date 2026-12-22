import { freeAccessDaysFrom, gitHubSignInFrom, googleSignInFrom, hostedFrom, microsoftSignInFrom, signUpAttemptsFrom, signUpPolicyFrom, stripeConfigurationFrom } from "@huygen/api";

try {
  signUpPolicyFrom(process.env);
  signUpAttemptsFrom(process.env);
  hostedFrom(process.env);
  stripeConfigurationFrom(process.env);
  freeAccessDaysFrom(process.env);
  googleSignInFrom(process.env);
  microsoftSignInFrom(process.env);
  gitHubSignInFrom(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
