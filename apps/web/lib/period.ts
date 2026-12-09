const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function formatDate(date: string) {
  return dateFormat.format(new Date(`${date}T00:00:00Z`));
}

export function formatPeriod({ from, to }: { from: string; to: string }) {
  return `${formatDate(from)} – ${formatDate(to)}`;
}

export function previousMonth(today: Date) {
  const firstOfThisMonth = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1);
  const lastOfPreviousMonth = new Date(firstOfThisMonth - 24 * 60 * 60 * 1000);
  const firstOfPreviousMonth = new Date(Date.UTC(lastOfPreviousMonth.getUTCFullYear(), lastOfPreviousMonth.getUTCMonth(), 1));
  return {
    from: firstOfPreviousMonth.toISOString().slice(0, 10),
    to: lastOfPreviousMonth.toISOString().slice(0, 10),
  };
}
