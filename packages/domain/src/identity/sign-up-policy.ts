import { users, type Database, type Transaction } from "@huygen/db";

export const signUpPolicies = ["first", "open"] as const;

export type SignUpPolicy = (typeof signUpPolicies)[number];

export const defaultSignUpPolicy: SignUpPolicy = "first";

export async function anAccountExists(executor: Database | Transaction) {
  const [account] = await executor.select({ id: users.id }).from(users).limit(1);
  return account !== undefined;
}
