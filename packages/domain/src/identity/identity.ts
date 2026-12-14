import { randomUUID } from "node:crypto";
import { asc, asMemberUser, enterWorkspace, eq, members, workspaces, type Database, type Role } from "@huygen/db";
import { createBetterAuth, isBetterAuthError, type IdentityOptions } from "./better-auth";
import { InvalidInput } from "../invalid-input";
import { roleAllows } from "./roles";

export interface Actor {
  userId: string;
  email: string;
  workspaceId: string;
  role: Role;
}

export interface Credentials {
  email: string;
  password: string;
}

export interface SignedIn {
  actor: Actor;
  sessionCookies: string[];
}

export class Unauthenticated extends Error {
  constructor() {
    super("Sign in to continue.");
  }
}

export class Forbidden extends Error {
  constructor() {
    super("Your role does not allow this.");
  }
}

export class InvalidCredentials extends Error {
  constructor() {
    super("The email address or password is wrong.");
  }
}

function emailTaken() {
  return new InvalidInput<keyof Credentials>({ email: "An account with this email address already exists." });
}

export type Identity = ReturnType<typeof createIdentity>;

export function createIdentity(database: Database, options: IdentityOptions) {
  const auth = createBetterAuth(database, options);

  async function membershipOf(userId: string) {
    const [membership] = await asMemberUser(database, userId, (transaction) =>
      transaction
        .select({ workspaceId: members.workspaceId, role: members.role })
        .from(members)
        .where(eq(members.userId, userId))
        .orderBy(asc(members.createdAt))
        .limit(1),
    );
    return membership;
  }

  return {
    signUp({ email, password }: Credentials): Promise<SignedIn> {
      return database.transaction(async (transaction) => {
        const { headers, response } = await createBetterAuth(transaction, options)
          .api.signUpEmail({ body: { email, password, name: "" }, returnHeaders: true })
          .catch((error: unknown) => {
            throw isBetterAuthError(error, "UNPROCESSABLE_ENTITY") ? emailTaken() : error;
          });
        const workspaceId = randomUUID();
        await enterWorkspace(transaction, workspaceId);
        await transaction.insert(workspaces).values({ id: workspaceId, invoiceEmailAddress: response.user.email });
        await transaction.insert(members).values({ workspaceId, userId: response.user.id, role: "owner" });
        return {
          actor: { userId: response.user.id, email: response.user.email, workspaceId, role: "owner" },
          sessionCookies: headers.getSetCookie(),
        };
      });
    },

    async signIn({ email, password }: Credentials): Promise<SignedIn> {
      const { headers, response } = await auth.api
        .signInEmail({ body: { email, password }, returnHeaders: true })
        .catch((error: unknown) => {
          throw isBetterAuthError(error, "UNAUTHORIZED") ? new InvalidCredentials() : error;
        });
      const membership = await membershipOf(response.user.id);
      if (!membership) throw new Unauthenticated();
      return {
        actor: { userId: response.user.id, email: response.user.email, ...membership },
        sessionCookies: headers.getSetCookie(),
      };
    },

    async signOut(requestHeaders: Headers) {
      const { headers } = await auth.api.signOut({ headers: requestHeaders, returnHeaders: true });
      return { sessionCookies: headers.getSetCookie() };
    },

    async authenticate(requestHeaders: Headers, required: Role = "member"): Promise<Actor> {
      const session = await auth.api.getSession({ headers: requestHeaders });
      if (!session) throw new Unauthenticated();
      const membership = await membershipOf(session.user.id);
      if (!membership) throw new Unauthenticated();
      if (!roleAllows(membership.role, required)) throw new Forbidden();
      return { userId: session.user.id, email: session.user.email, ...membership };
    },
  };
}
