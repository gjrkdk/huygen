import { InvalidInput } from "../../../invalid-input";
import { readCsv } from "./csv-file";

export interface CsvFile {
  file: string;
}

export function csvTableOf(file: string) {
  const [header, ...rows] = readCsv(file);
  if (!header) throw new InvalidInput<keyof CsvFile>({ file: "The file is empty. Upload a CSV export with a header row." });
  return { columns: header.map((column) => column.trim()), rows };
}

export function readCsvColumns(file: string) {
  return { columns: csvTableOf(file).columns };
}
