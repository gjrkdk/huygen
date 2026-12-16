import { InvalidInput } from "../../../invalid-input";
import { readCsv } from "./csv-file";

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
  return { columns: csvTableOf(file).columns };
}
