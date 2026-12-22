import type { TimeRange } from "../suggestion";
import type { ActivityMoment, ActivityProvider, ProviderActivity } from "./activity-source";

const longestKept = 5 * 60 * 1000;

interface KeptMoments {
  provider: ActivityProvider;
  range: TimeRange;
  moments: Promise<ActivityMoment[]>;
  dropping?: NodeJS.Timeout;
}

export interface KeptActivity {
  keeping(activity: ProviderActivity): ProviderActivity;
  forget(userId: string): void;
}

function covers(kept: TimeRange, asked: TimeRange) {
  return kept.from <= asked.from && asked.to <= kept.to;
}

export function keptActivity(): KeptActivity {
  const keptOfUsers = new Map<string, Set<KeptMoments>>();

  function drop(userId: string, kept: KeptMoments) {
    const ofUser = keptOfUsers.get(userId);
    ofUser?.delete(kept);
    if (ofUser?.size === 0) keptOfUsers.delete(userId);
  }

  function dropInTime(userId: string, kept: KeptMoments) {
    if (!keptOfUsers.get(userId)?.has(kept)) return;
    kept.dropping = setTimeout(() => drop(userId, kept), longestKept);
    kept.dropping.unref();
  }

  function keep(userId: string, kept: KeptMoments) {
    keptOfUsers.set(userId, (keptOfUsers.get(userId) ?? new Set()).add(kept));
    kept.moments.then(
      () => dropInTime(userId, kept),
      () => drop(userId, kept),
    );
    return kept;
  }

  return {
    keeping({ provider, momentsOf }) {
      return {
        provider,
        async momentsOf(userId, range, rangeToKeep = range) {
          const known = [...(keptOfUsers.get(userId) ?? [])].find((kept) => kept.provider === provider && covers(kept.range, range));
          const { moments } = known ?? keep(userId, { provider, range: rangeToKeep, moments: momentsOf(userId, rangeToKeep) });
          return (await moments).filter(({ at }) => at >= range.from && at < range.to);
        },
      };
    },

    forget(userId) {
      for (const { dropping } of keptOfUsers.get(userId) ?? []) clearTimeout(dropping);
      keptOfUsers.delete(userId);
    },
  };
}
