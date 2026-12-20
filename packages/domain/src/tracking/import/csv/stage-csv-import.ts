import { imports, inWorkspace, type Database } from "@huygen/db";
import { refuseWhileReadOnly } from "../../../identity/read-only-workspace";
import type { Actor } from "../../../identity/identity";
import { newClientDefaultsIn } from "../../../identity/workspace-settings";
import { rejectInvalid } from "../../../invalid-input";
import { workspaceCountryOf } from "../../client";
import { WorkspaceCountryMissing } from "../import-errors";
import { discardExpiredImports, previewOf, stagedImport } from "../staged-import";
import { readCsvRows, type CsvMapping } from "./csv-rows";
import { currencyClashOf, peopleOf, type StagedCsv } from "./csv-source";
import { csvTableOf } from "./read-csv-columns";
import { refuseUnlessAdmin } from "../../../identity/admins-only";

export type { CsvMapping } from "./csv-rows";

export interface CsvUpload {
  file: string;
  tool: string;
  mapping: CsvMapping;
}

const longestToolName = 100;

function toolProblem(tool: string) {
  if (!tool) return "Enter the name of the tool the file comes from.";
  if (tool.length > longestToolName) return `The name of the tool is at most ${longestToolName} characters.`;
  return undefined;
}

export async function stageCsvImport(database: Database, actor: Actor, upload: CsvUpload) {
  refuseUnlessAdmin(actor, "imports");
  const tool = upload.tool.trim();
  rejectInvalid<keyof CsvUpload>({ tool: toolProblem(tool) });
  const { columns, rows: records } = csvTableOf(upload.file);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    if (!(await workspaceCountryOf(transaction, actor.workspaceId))) throw new WorkspaceCountryMissing();
    const { currency } = await newClientDefaultsIn(transaction, actor.workspaceId);
    const { rows, dateOrders } = readCsvRows(columns, records, upload.mapping, currency);
    if (peopleOf(rows).length <= 1) rejectInvalid<"currency">({ currency: currencyClashOf(rows) });
    const stored: StagedCsv = { tool, rows, dateOrders };
    await discardExpiredImports(transaction, actor.workspaceId);
    const [staged] = await transaction
      .insert(imports)
      .values({ workspaceId: actor.workspaceId, userId: actor.userId, source: "csv", tool, stagedData: stored })
      .returning({ id: imports.id, source: imports.source, stagedAt: imports.stagedAt });
    return previewOf(transaction, actor, stagedImport(staged!, stored));
  });
}
