import type { ActivityTexts } from "@/lib/activity-texts";
import type { SuggestionFromMoments } from "@/lib/suggestions";

export function ActivityMoments({ moments, texts }: { moments: SuggestionFromMoments["moments"]; texts: ActivityTexts }) {
  return (
    <ul aria-label={texts.moments} className="flex flex-col gap-1">
      {moments.map((moment) => (
        <li key={`${moment.at}-${moment.kind}-${moment.url}`} className="flex gap-3">
          <span className="tabular-nums">{moment.time}</span>
          <span>
            {texts.kinds[moment.kind]}:{" "}
            <a href={moment.url} target="_blank" rel="noreferrer" className="font-medium text-stone-600 underline">
              {moment.title}
            </a>
            <span className="block text-xs">
              {texts.sources[moment.source]}, {moment.place}
              {moment.madeWithAgent && `, ${texts.madeWithAgent}`}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
