export const signUpPolicies = ["first", "open"] as const;

export type SignUpPolicy = (typeof signUpPolicies)[number];

export const defaultSignUpPolicy: SignUpPolicy = "first";
