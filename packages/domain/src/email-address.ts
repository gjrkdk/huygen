const emailAddress = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmailAddress(value: string) {
  return emailAddress.test(value);
}

export const emailAddressProblem = "Enter an email address, such as billing@example.com.";

export const emailAddressesProblem = "Enter each invoice email address as an email address, such as billing@example.com.";
