import { and, asc, asMemberUser, eq, isNull, machines, users, type Database, type Transaction } from "@huygen/db";
import { Unauthenticated, type Actor } from "../../identity/identity";
import { hashOfToken, newToken } from "../../identity/token";
import { rejectInvalid } from "../../invalid-input";
import { isUuid } from "../project";

export interface Machine {
  id: string;
  name: string;
  typesPrompts: boolean;
  addedAt: Date;
  lastReportedAt: Date | null;
  revokedAt: Date | null;
}

export type MachineDetails = Pick<Machine, "name" | "typesPrompts">;

export interface AddedMachine {
  machine: Machine;
  token: string;
}

type MachineOwner = Pick<Actor, "userId">;

export class MachineNotFound extends Error {
  constructor() {
    super("You have no such machine.");
  }
}

const maxNameLength = 100;

const machineColumns = {
  id: machines.id,
  name: machines.name,
  typesPrompts: machines.typesPrompts,
  addedAt: machines.createdAt,
  lastReportedAt: machines.lastReportedAt,
  revokedAt: machines.revokedAt,
};

function validated({ name, typesPrompts }: MachineDetails): MachineDetails {
  const trimmed = name.trim();
  rejectInvalid<keyof MachineDetails>({
    name: trimmed === "" ? "Enter a name for the machine." : trimmed.length > maxNameLength ? `Keep the name to ${maxNameLength} characters.` : undefined,
  });
  return { name: trimmed, typesPrompts };
}

function ownMachine(owner: MachineOwner, id: string) {
  if (!isUuid(id)) throw new MachineNotFound();
  return and(eq(machines.userId, owner.userId), eq(machines.id, id));
}

async function refuseDeletedAccount(transaction: Transaction, { userId }: MachineOwner) {
  const [account] = await transaction
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .for("key share");
  if (!account) throw new Unauthenticated();
}

export async function addMachine(database: Database, owner: MachineOwner, details: MachineDetails): Promise<AddedMachine> {
  const valid = validated(details);
  const token = newToken();
  return asMemberUser(database, owner.userId, async (transaction) => {
    await refuseDeletedAccount(transaction, owner);
    const [machine] = await transaction
      .insert(machines)
      .values({ userId: owner.userId, ...valid, tokenHash: hashOfToken(token) })
      .returning(machineColumns);
    return { machine: machine!, token };
  });
}

export function listMachines(database: Database, owner: MachineOwner): Promise<Machine[]> {
  return asMemberUser(database, owner.userId, (transaction) =>
    transaction.select(machineColumns).from(machines).where(eq(machines.userId, owner.userId)).orderBy(asc(machines.createdAt), asc(machines.id)),
  );
}

export async function changeMachine(database: Database, owner: MachineOwner, id: string, details: MachineDetails): Promise<Machine> {
  const own = ownMachine(owner, id);
  const valid = validated(details);
  return asMemberUser(database, owner.userId, async (transaction) => {
    const [changed] = await transaction.update(machines).set(valid).where(own).returning(machineColumns);
    if (!changed) throw new MachineNotFound();
    return changed;
  });
}

export async function revokeMachine(database: Database, owner: MachineOwner, id: string, now = new Date()): Promise<void> {
  const own = ownMachine(owner, id);
  await asMemberUser(database, owner.userId, async (transaction) => {
    const [found] = await transaction.select({ id: machines.id }).from(machines).where(own);
    if (!found) throw new MachineNotFound();
    await transaction
      .update(machines)
      .set({ tokenHash: null, revokedAt: now })
      .where(and(own, isNull(machines.revokedAt)));
  });
}

export async function forgetMachinesOf(transaction: Transaction, userId: string) {
  await transaction.delete(machines).where(eq(machines.userId, userId));
}
