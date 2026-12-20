import Link from "next/link";
import { planLimitTextsFor, type ReadOnlyRefusal } from "./plan-limit-texts";

export function ReadOnlyNotice({ state, browserLanguages, showsPlan }: { state: ReadOnlyRefusal; browserLanguages: readonly string[]; showsPlan: boolean }) {
  const texts = planLimitTextsFor(browserLanguages);
  return (
    <p role="status" className="bg-red-50 px-6 py-2 text-center text-sm text-red-900">
      {texts.readOnly(state)} {texts.readOnlyReading} {texts.readOnlyRemedy(state)}{" "}
      {showsPlan && (
        <Link href="/settings/plan" className="font-medium underline">
          {texts.planLink}
        </Link>
      )}
    </p>
  );
}
