import type { Invoice } from "../src/billing/invoice-store";

export function timeLinesOf(invoice: Pick<Invoice, "lines">) {
  return invoice.lines.map((line) => {
    if (line.kind !== "time") throw new Error(`Line ${line.id} is not a time line.`);
    return line;
  });
}
