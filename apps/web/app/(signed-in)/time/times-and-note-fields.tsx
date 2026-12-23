import type { CalendarTexts } from "@/lib/calendar-texts";
import type { useFormProblem } from "@/lib/form-problem";
import { inputClass } from "./destination-fields";

interface TimesAndNote {
  times: { start: string; end: string } | null;
  note: string;
}

export function changedTimesAndNoteIn(data: FormData, { times, note: suggestedNote }: TimesAndNote) {
  const [start, end, note] = [data.get("start"), data.get("end"), data.get("note")].map(String) as [string, string, string];
  return {
    ...(start !== (times?.start ?? "") || end !== (times?.end ?? "") ? { start, end } : {}),
    ...(note !== suggestedNote ? { note } : {}),
  };
}

export function TimesAndNoteFields({
  suggested: { times, note },
  problem,
  texts,
}: {
  suggested: TimesAndNote;
  problem: Pick<ReturnType<typeof useFormProblem<"start" | "end" | "note">>, "describedBy" | "fieldError">;
  texts: Pick<CalendarTexts, "start" | "end" | "note">;
}) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1">
          {texts.start}
          <input name="start" type="time" required={times !== null} defaultValue={times?.start} {...problem.describedBy("start")} className={inputClass} />
        </label>
        {problem.fieldError("start")}
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1">
          {texts.end}
          <input name="end" type="time" required={times !== null} defaultValue={times?.end} {...problem.describedBy("end")} className={inputClass} />
        </label>
        {problem.fieldError("end")}
      </div>
      <div className="flex basis-full flex-col gap-1">
        <label className="flex flex-col gap-1">
          {texts.note}
          <input name="note" defaultValue={note} {...problem.describedBy("note")} className={inputClass} />
        </label>
        {problem.fieldError("note")}
      </div>
    </>
  );
}
