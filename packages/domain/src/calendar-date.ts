const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export function isCalendarDate(text: string) {
  if (!isoDate.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}
