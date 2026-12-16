import { randomUUID } from "node:crypto";
import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { defaultVatRateOf } from "../identity/workspace-settings";
import { rejectInvalid } from "../invalid-input";
import type { Money } from "../tracking/project";
import { existingDraft, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { lineAuditValuesOf, lineOn, vatRateUnder, withLineAdded } from "./invoice";
import { saveInvoice } from "./invoice-store";
import { quantityProblem, quantityToThousandths, unitPriceProblem } from "./manual-line-values";
import { vatRateProblem, vatRateToBasisPoints } from "./vat-rate";
import { refuseUnlessAdmin } from "../identity/admins-only";

export interface NewInvoiceLine {
  description: string;
  quantity: string;
  unitPrice: Money;
  vatRate?: string | undefined;
}

function validated(line: NewInvoiceLine) {
  const description = line.description.trim();
  const quantity = quantityToThousandths(line.quantity);
  const vatRate = line.vatRate === undefined ? undefined : vatRateToBasisPoints(line.vatRate);
  rejectInvalid<keyof NewInvoiceLine>({
    description: description === "" ? "Enter a description." : undefined,
    quantity: quantity === undefined ? quantityProblem : undefined,
    unitPrice: unitPriceProblem(line.unitPrice),
    vatRate: line.vatRate !== undefined && vatRate === undefined ? vatRateProblem : undefined,
  });
  return { description, quantity: quantity!, unitPrice: line.unitPrice, vatRate };
}

export async function addDraftInvoiceLine(
  database: Database,
  actor: Actor,
  invoiceId: string,
  line: NewInvoiceLine,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  const { vatRate, ...values } = validated(line);
  validatedToday(today);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await existingDraft(transaction, actor.workspaceId, invoiceId);
    const id = randomUUID();
    const after = withLineAdded(before, {
      id,
      ...values,
      vatRate: vatRate ?? vatRateUnder(before.taxTreatment, await defaultVatRateOf(transaction, actor.workspaceId)),
    });
    await saveInvoice(transaction, actor, after);
    await recordAudit(transaction, actor, {
      action: "invoice.line_added",
      subjectId: after.id,
      before: null,
      after: lineAuditValuesOf(lineOn(after, id)),
    });
    return withDatesThatApply(transaction, actor.workspaceId, after, today);
  });
}
