import { freeAccessDaysFrom, gitHubAppSlugFrom, gitHubSignInFrom, googleSignInFrom, hostedFrom, linearConnectionFrom, microsoftSignInFrom, signUpAttemptsFrom, signUpPolicyFrom, stripeConfigurationFrom } from "@huygen/api";

try {
  signUpPolicyFrom(process.env);
  signUpAttemptsFrom(process.env);
  hostedFrom(process.env);
  stripeConfigurationFrom(process.env);
  freeAccessDaysFrom(process.env);
  googleSignInFrom(process.env);
  microsoftSignInFrom(process.env);
  gitHubSignInFrom(process.env);
  gitHubAppSlugFrom(process.env);
  linearConnectionFrom(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
