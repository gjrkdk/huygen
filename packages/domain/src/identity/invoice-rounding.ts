import { eq, inWorkspace, workspaces, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { isRoundingDirection, isRoundingStep, type InvoiceRounding } from "../billing/rounding";
import { InvalidInput } from "../invalid-input";
import type { Actor } from "./identity";
import { refuseUnlessAdmin } from "./admins-only";

export interface InvoiceRoundingInput {
  stepMinutes: number | null;
  direction: string;
}

const columns = {
  stepMinutes: workspaces.invoiceRoundingStepMinutes,
  direction: workspaces.invoiceRoundingDirection,
};

const stepProblem = "Choose no rounding or a step of 6, 15 or 30 minutes.";
const directionProblem = "Choose to round up or to the nearest step.";

function validated({ stepMinutes, direction }: InvoiceRoundingInput): InvoiceRounding {
  if (isRoundingStep(stepMinutes) && isRoundingDirection(direction)) return { stepMinutes, direction };
  throw new InvalidInput<keyof InvoiceRoundingInput>({
    ...(isRoundingStep(stepMinutes) ? {} : { stepMinutes: stepProblem }),
    ...(isRoundingDirection(direction) ? {} : { direction: directionProblem }),
  });
}

export async function invoiceRoundingOf(transaction: Transaction, workspaceId: string): Promise<InvoiceRounding> {
  const [row] = await transaction.select(columns).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row!;
}

export async function getInvoiceRounding(database: Database, actor: Actor) {
  refuseUnlessAdmin(actor, "settings");
  return inWorkspace(database, actor.workspaceId, (transaction) => invoiceRoundingOf(transaction, actor.workspaceId));
}

export async function changeInvoiceRounding(database: Database, actor: Actor, input: InvoiceRoundingInput) {
  refuseUnlessAdmin(actor, "settings");
  const rounding = validated(input);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction
      .select(columns)
      .from(workspaces)
      .where(eq(workspaces.id, actor.workspaceId))
      .for("update");
    const [after] = await transaction
      .update(workspaces)
      .set({ invoiceRoundingStepMinutes: rounding.stepMinutes, invoiceRoundingDirection: rounding.direction })
      .where(eq(workspaces.id, actor.workspaceId))
      .returning(columns);
    await recordAudit(transaction, actor, {
      action: "workspace.invoice_rounding_changed",
      subjectId: actor.workspaceId,
      before,
      after,
    });
    return after!;
  });
}
