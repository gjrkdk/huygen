export function previousMonth(today: Date) {
  const firstOfThisMonth = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1);
  const lastOfPreviousMonth = new Date(firstOfThisMonth - 24 * 60 * 60 * 1000);
  const firstOfPreviousMonth = new Date(Date.UTC(lastOfPreviousMonth.getUTCFullYear(), lastOfPreviousMonth.getUTCMonth(), 1));
  return {
    from: firstOfPreviousMonth.toISOString().slice(0, 10),
    to: lastOfPreviousMonth.toISOString().slice(0, 10),
  };
}
