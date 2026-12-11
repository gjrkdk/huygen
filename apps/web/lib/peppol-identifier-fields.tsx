import type { ReactNode } from "react";

export interface PeppolIdentifier {
  scheme: string;
  value: string;
}

export type DerivedPeppolIdentifier = PeppolIdentifier | null | "derived when saved";

type InvalidMarkers = { "aria-invalid"?: boolean; "aria-describedby"?: string };

export function fixedPeppolIdentifierFrom(data: FormData): PeppolIdentifier | null {
  const scheme = String(data.get("peppolScheme") ?? "").trim();
  const value = String(data.get("peppolValue") ?? "").trim();
  return scheme || value ? { scheme, value } : null;
}

function derivedNote(derived: DerivedPeppolIdentifier) {
  if (derived === "derived when saved") return "Leave both empty to derive it from the country and the VAT or registration number.";
  if (derived === null) return "None can be derived from the country and number. Fill in both to set one.";
  return `Derived: ${derived.scheme} ${derived.value}. Leave both empty to use it, or fill in both to set another.`;
}

export function PeppolIdentifierFields({
  fixed,
  derived,
  invalid,
  error,
}: {
  fixed: PeppolIdentifier | null | undefined;
  derived: DerivedPeppolIdentifier;
  invalid: InvalidMarkers;
  error: ReactNode;
}) {
  const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="font-medium">Peppol identifier</legend>
      <p className="text-stone-600">{derivedNote(derived)}</p>
      <div className="flex gap-2">
        <label className="flex w-28 flex-col gap-1 font-medium">
          Scheme
          <input
            name="peppolScheme"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={fixed?.scheme ?? ""}
            placeholder={typeof derived === "object" ? derived?.scheme : undefined}
            {...invalid}
            className={inputClass}
          />
        </label>
        <label className="flex flex-1 flex-col gap-1 font-medium">
          Identifier
          <input
            name="peppolValue"
            autoComplete="off"
            defaultValue={fixed?.value ?? ""}
            placeholder={typeof derived === "object" ? derived?.value : undefined}
            {...invalid}
            className={inputClass}
          />
        </label>
      </div>
      {error}
    </fieldset>
  );
}
