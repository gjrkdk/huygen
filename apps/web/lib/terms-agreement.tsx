import Link from "next/link";
import type { ReactNode } from "react";
import { legalPath } from "./legal-links";

export const agreementField = "agreedToTerms";

export function TermsAgreement({ describedBy, error }: { describedBy: object; error: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-start gap-2 text-sm">
        <input name={agreementField} type="checkbox" {...describedBy} className="mt-1" />
        <span>
          I agree to the{" "}
          <Link href={legalPath("en", "terms")} target="_blank" className="font-medium text-stone-900 underline">
            terms
          </Link>{" "}
          and the{" "}
          <Link href={legalPath("en", "privacy")} target="_blank" className="font-medium text-stone-900 underline">
            privacy statement
          </Link>
          .
        </span>
      </label>
      {error}
    </div>
  );
}
