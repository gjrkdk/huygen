export interface RateLimit {
  attempts: number;
  windowMilliseconds: number;
  now?: (() => number) | undefined;
}

export type SecondsToWait = (key: string) => number | null;

export function rateLimit({ attempts, windowMilliseconds, now = Date.now }: RateLimit): SecondsToWait {
  const windows = new Map<string, { startedAt: number; attempts: number }>();

  return (key) => {
    const moment = now();
    for (const [known, { startedAt }] of windows) if (moment - startedAt >= windowMilliseconds) windows.delete(known);
    const current = windows.get(key) ?? { startedAt: moment, attempts: 0 };
    if (current.attempts >= attempts) return Math.ceil((current.startedAt + windowMilliseconds - moment) / 1000);
    windows.set(key, { ...current, attempts: current.attempts + 1 });
    return null;
  };
}
