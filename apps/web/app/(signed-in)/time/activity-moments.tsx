import type { ActivityTexts } from "@/lib/activity-texts";
import type { SuggestionFromMoments } from "@/lib/suggestions";

export function ActivityMoments({ label, moments, texts }: { label: string; moments: SuggestionFromMoments["moments"]; texts: ActivityTexts }) {
  return (
    <ul aria-label={label} className="flex flex-col gap-1">
      {moments.map((moment, index) => (
        <li key={index} className="flex gap-3">
          <span className="tabular-nums">{moment.time}</span>
          <span>
            {texts.kinds[moment.kind]}
            {moment.title !== null && ": "}
            {moment.url === null ? (
              <span className="font-medium text-stone-600">{moment.title}</span>
            ) : (
              <a href={moment.url} target="_blank" rel="noreferrer" className="font-medium text-stone-600 underline">
                {moment.title}
              </a>
            )}
            <span className="block text-xs">
              {moment.source === "agent" ? moment.agent : texts.sources[moment.source]}, {moment.place}
              {moment.madeWithAgent && `, ${texts.madeWithAgent}`}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
