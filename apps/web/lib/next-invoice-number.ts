const prefixPattern = /^(?=.*[A-Za-z])[A-Za-z0-9./_-]{0,19}[A-Za-z./_-]$/;
const largestNumber = 999_999_999;
const numberWidth = 4;

export function nextInvoiceNumberOf(prefixInput: string, numberInput: string, year: number) {
  const prefix = prefixInput.trim();
  const text = numberInput.trim();
  const number = /^\d+$/.test(text) ? Number(text) : 0;
  if (number < 1 || number > largestNumber) return null;
  const padded = String(number).padStart(numberWidth, "0");
  if (prefix === "") return `${year}-${padded}`;
  return prefixPattern.test(prefix) ? `${prefix}${padded}` : null;
}
