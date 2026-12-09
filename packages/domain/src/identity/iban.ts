const ibanShape = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;

function remainderOf97(digits: string) {
  return [...digits].reduce((remainder, digit) => (remainder * 10 + Number(digit)) % 97, 0);
}

export function compactCode(value: string) {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isValidIban(iban: string) {
  if (!ibanShape.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const digits = [...rearranged].map((character) => String(parseInt(character, 36))).join("");
  return remainderOf97(digits) === 1;
}
