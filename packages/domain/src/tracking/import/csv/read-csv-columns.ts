import { refuseUnlessAdmin } from "../../../identity/admins-only";
import type { Actor } from "../../../identity/identity";
import { InvalidInput } from "../../../invalid-input";
import { readCsv } from "./csv-file";
import { recogniseExport } from "./recognise-csv-export";

export interface CsvFile {
  file: string;
}

const largestFile = 10 * 1024 * 1024;

export function csvTableOf(file: string) {
  if (file.length > largestFile) throw new InvalidInput<keyof CsvFile>({ file: "The file is larger than 10 MB. Export a shorter period and import it in parts." });
  const [header, ...rows] = readCsv(file);
  if (!header) throw new InvalidInput<keyof CsvFile>({ file: "The file is empty. Upload a CSV export with a header row." });
  return { columns: header.map((column) => column.trim()), rows };
}

export function readCsvColumns(file: string) {
  const { columns } = csvTableOf(file);
  return { columns, recognised: recogniseExport(columns) };
}

export function readImportColumns(actor: Actor, file: string) {
  refuseUnlessAdmin(actor, "imports");
  return readCsvColumns(file);
}
